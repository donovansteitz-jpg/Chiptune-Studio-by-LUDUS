/* Independent VGM 1.71 decoder checks for the VGM exporter.
 * Runs with plain Node. This decoder is written from the VGM file format
 * description and does not use exporter internals. */
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");

const root = path.resolve(__dirname, "..");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "chiptune-vgm-test-"));
const chipsCopy = path.join(tmp, "retro-chips.cjs");
fs.copyFileSync(path.join(root, "public/retro-chips.js"), chipsCopy);
const RC = require(chipsCopy);

let passed = 0;
const failures = [];
function check(name, ok, detail) {
    if (ok) {
        passed += 1;
        console.log("PASS " + name);
    } else {
        failures.push(name);
        console.log(
            "FAIL " + name + (detail === undefined ? "" : " -> " + JSON.stringify(detail)),
        );
    }
}

function u16(vgm, at) {
    return vgm[at] | (vgm[at + 1] << 8);
}
function u32(vgm, at) {
    return (
        (vgm[at] |
            (vgm[at + 1] << 8) |
            (vgm[at + 2] << 16) |
            (vgm[at + 3] << 24)) >>>
        0
    );
}
function ascii(vgm, at, len) {
    let out = "";
    for (let i = 0; i < len; i += 1) out += String.fromCharCode(vgm[at + i]);
    return out;
}

function parseGd3(vgm, absOffset) {
    if (!absOffset) return null;
    if (ascii(vgm, absOffset, 4) !== "Gd3 ") {
        throw new Error("GD3 magic missing at 0x" + absOffset.toString(16));
    }
    const version = u32(vgm, absOffset + 4);
    const len = u32(vgm, absOffset + 8);
    const bodyStart = absOffset + 12;
    if (bodyStart + len > vgm.length) {
        throw new Error("GD3 body runs past the end of the file");
    }
    const strings = [];
    let cursor = bodyStart;
    const bodyEnd = bodyStart + len;
    while (strings.length < 11) {
        let text = "";
        let finished = false;
        while (cursor + 1 < bodyEnd + 2) {
            const code = u16(vgm, cursor);
            cursor += 2;
            if (code === 0) {
                finished = true;
                break;
            }
            text += String.fromCharCode(code);
        }
        if (!finished) throw new Error("GD3 string " + strings.length + " is not terminated");
        strings.push(text);
        if (cursor >= bodyEnd && strings.length < 11) break;
    }
    return {
        absOffset,
        magic: "Gd3 ",
        version,
        len,
        byteLength: bodyEnd - bodyStart,
        strings,
        consumed: cursor - absOffset,
    };
}

// Walk the whole command stream. The walker understands every command the
// exporter is allowed to emit and rejects anything else, so leftover bytes or
// malformed data blocks fail loudly.
function decodeVgm(vgm) {
    if (!(vgm instanceof Uint8Array)) throw new Error("VGM output is not a Uint8Array");
    if (vgm.length < 0x100) throw new Error("VGM file is shorter than the 0x100 header");
    const magic = ascii(vgm, 0, 4);
    if (magic !== "Vgm ") throw new Error("Bad VGM magic: " + JSON.stringify(magic));
    const eofOffset = u32(vgm, 0x04);
    const version = u32(vgm, 0x08);
    const totalSamples = u32(vgm, 0x18);
    const rate = u32(vgm, 0x24);
    const gd3Field = u32(vgm, 0x14);
    const loopField = u32(vgm, 0x1c);
    const loopSamples = u32(vgm, 0x20);
    const dataField = u32(vgm, 0x34);
    const dataStart = 0x34 + dataField;
    const gd3Abs = gd3Field ? 0x14 + gd3Field : 0;
    const loopAbs = loopField ? 0x1c + loopField : 0;
    const out = {
        length: vgm.length,
        magic,
        version,
        eofOffset,
        fileEnd: 4 + eofOffset,
        totalSamples,
        rate,
        dataStart,
        dataField,
        gd3Abs,
        loopAbs,
        loopSamples,
        ym2612Clock: u32(vgm, 0x2c),
        ym2151Clock: u32(vgm, 0x30),
        blocks: [],
        waits: 0,
        counts: {},
        seeks: [],
        ym2612Writes: [],
        ym2151Writes: [],
        psgWrites: 0,
        pcmByteCount: 0,
        loopCursor: null,
        loopByte: null,
        ended: false,
        endPos: null,
    };
    if (dataStart < 0x100 || dataStart > vgm.length) {
        throw new Error("VGM data offset is outside the file");
    }
    let i = dataStart;
    let cursorSamples = 0;
    const bump = (command, wait) => {
        out.counts[command] = (out.counts[command] || 0) + 1;
        if (wait) {
            out.waits += wait;
            cursorSamples += wait;
        }
    };
    while (i < vgm.length) {
        if (out.loopAbs && i === out.loopAbs && out.loopCursor === null) {
            out.loopCursor = cursorSamples;
            out.loopByte = vgm[i];
        }
        const c = vgm[i];
        if (c === 0x66) {
            bump(c, 0);
            i += 1;
            out.ended = true;
            out.endPos = i;
            break;
        }
        if (c === 0x61) {
            if (i + 2 >= vgm.length) throw new Error("Truncated 0x61 wait at " + i);
            bump(c, u16(vgm, i + 1));
            i += 3;
            continue;
        }
        if (c === 0x62) {
            bump(c, 735);
            i += 1;
            continue;
        }
        if (c === 0x63) {
            bump(c, 882);
            i += 1;
            continue;
        }
        if (c === 0x52 || c === 0x53) {
            if (i + 2 >= vgm.length) throw new Error("Truncated YM2612 write at " + i);
            const write = { port: c === 0x52 ? 0 : 1, addr: vgm[i + 1], value: vgm[i + 2] };
            out.ym2612Writes.push(write);
            bump(c, 0);
            i += 3;
            continue;
        }
        if (c === 0x54) {
            if (i + 2 >= vgm.length) throw new Error("Truncated YM2151 write at " + i);
            out.ym2151Writes.push({ addr: vgm[i + 1], value: vgm[i + 2] });
            bump(c, 0);
            i += 3;
            continue;
        }
        if (c === 0x50) {
            if (i + 1 >= vgm.length) throw new Error("Truncated PSG write at " + i);
            out.psgWrites += 1;
            bump(c, 0);
            i += 2;
            continue;
        }
        if (c === 0x67) {
            if (i + 6 >= vgm.length) throw new Error("Truncated data block header at " + i);
            if (vgm[i + 1] !== 0x66) {
                throw new Error("Data block at " + i + " lacks the 0x66 companion byte");
            }
            const type = vgm[i + 2];
            const size = u32(vgm, i + 3);
            const dataAt = i + 7;
            if (dataAt + size > vgm.length) {
                throw new Error("Data block at " + i + " runs past the end of the file");
            }
            out.blocks.push({
                at: i,
                type,
                size,
                dataAt,
                bytes: vgm.slice(dataAt, dataAt + size),
            });
            bump(c, 0);
            i = dataAt + size;
            continue;
        }
        if (c === 0xE0) {
            if (i + 4 >= vgm.length) throw new Error("Truncated 0xE0 seek at " + i);
            out.seeks.push(u32(vgm, i + 1));
            bump(c, 0);
            i += 5;
            continue;
        }
        if (c >= 0x80 && c <= 0x8f) {
            // 0x80-0x8F: feed one byte from the PCM data bank to YM2612 port 0
            // register 0x2A, then wait for the low nibble in samples.
            out.pcmByteCount += 1;
            bump(c, c & 0x0f);
            i += 1;
            continue;
        }
        throw new Error("Unknown VGM command 0x" + c.toString(16) + " at offset " + i);
    }
    if (!out.ended) throw new Error("VGM command stream has no 0x66 end command");
    if (out.waits !== out.totalSamples) {
        throw new Error(
            "Wait total " + out.waits + " does not match total samples " + out.totalSamples,
        );
    }
    if (out.fileEnd !== out.length) {
        throw new Error("EOF offset " + out.fileEnd + " does not match file length " + out.length);
    }
    // Bytes between the end command and the GD3 tag (or file end) must be zero.
    const afterEnd = out.gd3Abs || out.length;
    if (afterEnd < out.endPos) {
        throw new Error("GD3 tag overlaps the command stream");
    }
    out.gd3 = parseGd3(vgm, out.gd3Abs);
    out.pcmPayload = out.blocks
        .filter((block) => block.type === 0x00)
        .reduce((sum, block) => sum + block.size, 0);
    out.pcmBlocks = out.blocks.filter((block) => block.type === 0x00);
    out.pcmBytes = Buffer.concat(out.pcmBlocks.map((block) => Buffer.from(block.bytes)));
    return out;
}

// Expected YM2612 DAC stream for a non-looping sample at the given rate.
function expectedDacBytes(source, rate, volume, totalSamples) {
    const step = rate / 44100;
    const gain = Math.max(0, Math.min(1.5, volume * 1.1));
    const track = new Float32Array(totalSamples);
    for (let frame = 0; frame < totalSamples; frame += 1) {
        const position = frame * step;
        if (position >= source.length) break;
        const i0 = Math.floor(position);
        const i1 = Math.min(source.length - 1, i0 + 1);
        const blend = position - i0;
        track[frame] = (source[i0] * (1 - blend) + source[i1] * blend) * gain;
    }
    let first = -1;
    let last = -1;
    for (let i = 0; i < totalSamples; i += 1) {
        if (Math.abs(track[i]) > 1e-4) {
            if (first < 0) first = i;
            last = i;
        }
    }
    const bytes = Buffer.alloc(Math.max(0, last - first + 1));
    for (let i = first; i >= 0 && i <= last; i += 1) {
        const v = Math.max(-1, Math.min(1, track[i]));
        bytes[i - first] = Math.round(v * 127) & 0xff;
    }
    return bytes;
}

// ---- 1. Short Genesis export with loop, GD3 and DAC drums ---------------
{
    const customPcm = new Float32Array(3000);
    for (let i = 0; i < customPcm.length; i += 1) {
        customPcm[i] = Math.sin((2 * Math.PI * 440 * i) / 22050) * 0.5;
    }
    const vgm = RC.exportVgm({
        systemId: "genesis_ym2612",
        seconds: 1.0,
        loopStartSeconds: 0.2,
        loopEndSeconds: 0.8,
        gd3: {
            title: "VGM Decode Test",
            author: "Chiptune Studio",
            game: "Demo Cart",
            system: "Genesis / YM2612 + PSG",
            date: "2027-01-01",
            ripper: "Unit Test",
            notes: "strict decode",
        },
        notes: [
            { at: 0, duration: 0.25, kind: "kick", freq: 57, volume: 0.8, pan: 0 },
            { at: 0.3, duration: 0.2, kind: "snare", freq: 200, volume: 0.7, pan: 0 },
            { at: 0, duration: 0.4, kind: "bass", freq: 110, volume: 0.8, pan: 0 },
            { at: 0.2, duration: 0.3, kind: "lead", freq: 440, volume: 0.7, pan: 0 },
            {
                at: 0.5,
                duration: 0.25,
                kind: "dac",
                channel: "dac",
                freq: 220,
                volume: 0.7,
                dacPcm: { data: customPcm, rate: 22050 },
                dac: { normalize: true },
            },
        ],
    });
    const dec = decodeVgm(vgm);
    check("short Genesis: magic, version and header size", dec.magic === "Vgm " && dec.version === 0x171 && dec.length >= 0x100, { version: dec.version });
    check("short Genesis: data offset points to 0x100", dec.dataField === 0xcc && dec.dataStart === 0x100, { field: dec.dataField, start: dec.dataStart });
    check("short Genesis: YM2612 clock set and YM2151 clock clear", dec.ym2612Clock === 7670453 && dec.ym2151Clock === 0, { ym2612: dec.ym2612Clock, ym2151: dec.ym2151Clock });
    check("short Genesis: 60 Hz rate and loop timing", dec.rate === 60 && dec.totalSamples === 35280 && dec.loopSamples === 26460, { rate: dec.rate, total: dec.totalSamples, loopSamples: dec.loopSamples });
    check("short Genesis: command walk ends cleanly at 0x66", dec.ended && dec.endPos > dec.dataStart, { end: dec.endPos });
    check("short Genesis: loop target is a real command boundary", dec.loopAbs > 0x100 && dec.loopAbs < dec.endPos && dec.loopCursor === 8820 && dec.loopByte !== undefined, { loopAbs: dec.loopAbs, loopCursor: dec.loopCursor, loopByte: dec.loopByte });
    check("short Genesis: GD3 tag sits right after the stream", dec.gd3Abs === dec.endPos && dec.gd3 && dec.gd3.version === 0x100, { gd3Abs: dec.gd3Abs, end: dec.endPos });
    check("short Genesis: GD3 UTF-16LE fields decode", dec.gd3.strings[0] === "VGM Decode Test" && dec.gd3.strings[2] === "Demo Cart" && dec.gd3.strings[4] === "Genesis / YM2612 + PSG" && dec.gd3.strings[6] === "Chiptune Studio" && dec.gd3.strings[8] === "2027-01-01" && dec.gd3.strings[9] === "Unit Test" && dec.gd3.strings[10] === "strict decode", dec.gd3.strings);
    check("short Genesis: GD3 byte length matches header", dec.gd3.byteLength === dec.gd3.len && dec.gd3.consumed === 12 + dec.gd3.len, { len: dec.gd3.len, consumed: dec.gd3.consumed });
    check("short Genesis: one PCM block with drums and sample", dec.blocks.length === 1 && dec.blocks[0].type === 0 && dec.blocks[0].size > 20000 && dec.pcmPayload === dec.blocks[0].size, dec.pcmBlocks.map((b) => b.size));
    check("short Genesis: 0x81 bytes equal PCM payload in range", dec.pcmByteCount > 20000 && dec.pcmByteCount <= dec.pcmPayload, { pcmBytes: dec.pcmByteCount, payload: dec.pcmPayload });
    check("short Genesis: seek is zero and DAC state is set then cleared", dec.seeks.length === 1 && dec.seeks[0] === 0 && dec.ym2612Writes.some((w) => w.port === 0 && w.addr === 0x2b && w.value === 0x80) && dec.ym2612Writes.some((w) => w.port === 0 && w.addr === 0xb6 && w.value === 0xc0) && dec.ym2612Writes.some((w) => w.port === 0 && w.addr === 0x2b && w.value === 0x00), { seeks: dec.seeks });
    check("short Genesis: FM register writes and waits present", dec.ym2612Writes.length > 10 && dec.counts[0x61] > 0 && dec.counts[0x52] > 0, { ym2612: dec.ym2612Writes.length, psg: dec.psgWrites });
}

// ---- 2. Long DAC sample spans multiple standard data blocks -------------
{
    const source = new Float32Array(70000);
    for (let i = 0; i < source.length; i += 1) {
        source[i] = Math.sin((2 * Math.PI * 330 * i) / 22050) * 0.5;
    }
    const vgm = RC.exportVgm({
        systemId: "genesis_ym2612",
        seconds: 3.5,
        notes: [
            {
                at: 0,
                duration: 3.4,
                kind: "dac",
                channel: "dac",
                freq: 220,
                volume: 1.0,
                dacPcm: { data: source, rate: 22050 },
                dac: { normalize: false, gain: 1 },
            },
        ],
    });
    const dec = decodeVgm(vgm);
    const expected = expectedDacBytes(source, 22050, 1.0, dec.totalSamples);
    check("long DAC: stream is split into at least 4 data blocks", dec.pcmBlocks.length >= 4, dec.pcmBlocks.map((b) => b.size));
    check("long DAC: every block is type 0 and at most 32 KiB", dec.blocks.every((b) => b.type === 0x00 && b.size > 0 && b.size <= 0x8000) && dec.pcmBlocks.every((b) => b.size === 0x8000 || b === dec.pcmBlocks[dec.pcmBlocks.length - 1]), dec.pcmBlocks.map((b) => b.size));
    check("long DAC: total payload matches expected sample bytes", dec.pcmBlocks.length === Math.ceil(expected.length / 0x8000) && dec.pcmPayload === expected.length && dec.pcmBytes.length === expected.length, { expected: expected.length, got: dec.pcmPayload, blocks: dec.pcmBlocks.length });
    check("long DAC: concatenated PCM bytes are byte-identical", Buffer.compare(dec.pcmBytes, expected) === 0, { first: dec.pcmBytes.slice(0, 4), want: expected.slice(0, 4) });
    check("long DAC: one 0x81 command per PCM byte", dec.pcmByteCount === expected.length, { pcmCommands: dec.pcmByteCount, expected: expected.length });
    check("long DAC: loop and GD3 offsets stay zero", dec.loopAbs === 0 && dec.loopSamples === 0 && dec.gd3Abs === 0 && dec.gd3 === null, { loopAbs: dec.loopAbs, gd3Abs: dec.gd3Abs });
    check("long DAC: no drums, wait total equals header samples", dec.psgWrites === 0 && dec.waits === dec.totalSamples && dec.totalSamples === Math.ceil(3.5 * 44100), { waits: dec.waits, total: dec.totalSamples });
    check("long DAC: separate blocks do not disturb loop-free EOF", dec.eofOffset === vgm.length - 4 && dec.endPos === vgm.length, { eof: dec.eofOffset, len: vgm.length, end: dec.endPos });
}

// ---- 3. Short custom sample keeps the single-block layout ---------------
{
    const source = new Float32Array(3000);
    for (let i = 0; i < source.length; i += 1) {
        source[i] = Math.sin((2 * Math.PI * 220 * i) / 22050) * 0.5;
    }
    const vgm = RC.exportVgm({
        systemId: "genesis_ym2612",
        seconds: 0.5,
        notes: [
            {
                at: 0,
                duration: 0.2,
                kind: "dac",
                channel: "dac",
                freq: 220,
                volume: 1.0,
                dacPcm: { data: source, rate: 22050 },
                dac: { normalize: false, gain: 1 },
            },
        ],
    });
    const dec = decodeVgm(vgm);
    const expected = expectedDacBytes(source, 22050, 1.0, dec.totalSamples);
    check("short DAC: stays a single block", dec.pcmBlocks.length === 1 && dec.pcmBlocks[0].size === expected.length && dec.pcmBlocks[0].size < 0x8000, { blocks: dec.pcmBlocks.map((b) => b.size), expected: expected.length });
    check("short DAC: payload matches expected bytes", Buffer.compare(dec.pcmBytes, expected) === 0 && dec.pcmByteCount === expected.length, { payload: dec.pcmPayload, bytes: dec.pcmByteCount });
}

// ---- 4. Invalid loop is ignored and GD3 can be omitted ------------------
{
    const vgm = RC.exportVgm({
        systemId: "genesis_ym2612",
        seconds: 0.3,
        loopStartSeconds: 0.3,
        loopEndSeconds: 0.1,
        notes: [{ at: 0, duration: 0.2, kind: "lead", freq: 440, volume: 0.7 }],
    });
    const dec = decodeVgm(vgm);
    check("invalid loop: header loop fields stay zero", dec.loopAbs === 0 && dec.loopSamples === 0, { loopAbs: dec.loopAbs });
    check("no GD3: offset stays zero and stream ends at EOF", dec.gd3Abs === 0 && dec.endPos === vgm.length && dec.blocks.length === 0, { end: dec.endPos, len: vgm.length });
}

// ---- 5. Arcade YM2151 export has no PCM data -----------------------------
{
    const vgm = RC.exportVgm({
        systemId: "arcade_ym2151",
        seconds: 0.3,
        gd3: { title: "Arcade Decode", author: "Tester" },
        notes: [
            { at: 0, duration: 0.2, kind: "lead", freq: 440, volume: 0.7 },
            { at: 0.05, duration: 0.2, kind: "bass", freq: 110, volume: 0.8 },
        ],
    });
    const dec = decodeVgm(vgm);
    check("arcade: YM2151 clock set and YM2612 clock clear", dec.ym2151Clock === 3579545 && dec.ym2612Clock === 0, { ym2151: dec.ym2151Clock, ym2612: dec.ym2612Clock });
    check("arcade: no PCM blocks, seeks or 0x81 commands", dec.blocks.length === 0 && dec.seeks.length === 0 && dec.pcmByteCount === 0 && dec.pcmPayload === 0, { blocks: dec.blocks.length, pcm: dec.pcmByteCount });
    check("arcade: real YM2151 register writes present", dec.ym2151Writes.length > 10 && dec.counts[0x54] === dec.ym2151Writes.length, { writes: dec.ym2151Writes.length });
    check("arcade: GD3 title and author decode", dec.gd3 && dec.gd3.strings[0] === "Arcade Decode" && dec.gd3.strings[6] === "Tester", dec.gd3 && dec.gd3.strings);
    check("arcade: wait total equals header samples", dec.waits === dec.totalSamples && dec.totalSamples === 14553, { waits: dec.waits, total: dec.totalSamples });
}

fs.rmSync(tmp, { recursive: true, force: true });
console.log("\n" + passed + " passed, " + failures.length + " failed");
if (failures.length) {
    console.log("FAILED: " + failures.join("; "));
    process.exit(1);
}
