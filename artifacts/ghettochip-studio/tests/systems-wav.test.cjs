/* Golden accuracy checks for WAV export on all sixteen chip systems.
 *
 * - Renders the same fixed short song through every system's offline WAV
 *   renderer (retro cores, NES APU, Game Boy APU, S-DSP WebAssembly) and
 *   compares peak, RMS, zero-crossing rate and 8 frequency bands against
 *   tests/golden-systems.json.
 * - Compares live core output with WAV output for the thirteen RetroChips systems.
 * - Decodes the exported VGM stream for Genesis and Arcade and checks that the
 *   encoded pitch, waits and key-ons match the song.
 *
 * Run: node tests/systems-wav.test.cjs
 * Update golden values after an intentional sound change:
 *   node tests/systems-wav.test.cjs --update
 */
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const { pathToFileURL } = require("url");

const root = path.resolve(__dirname, "..");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "chiptune-systems-test-"));
const RATE = 44100;
const UPDATE = process.argv.includes("--update");

let passed = 0;
const failures = [];
function check(name, ok, detail) {
    if (ok) {
        passed += 1;
        console.log("PASS " + name);
    } else {
        failures.push(name);
        console.log("FAIL " + name + (detail === undefined ? "" : " -> " + JSON.stringify(detail)));
    }
}

function copyForRequire(rel, name) {
    const dest = path.join(tmp, name);
    fs.copyFileSync(path.join(root, rel), dest);
    return dest;
}

const RC = require(copyForRequire("public/retro-chips.js", "retro-chips.cjs"));
const NES = require(copyForRequire("public/nes-apu.js", "nes-apu.cjs"));
const GB = require(copyForRequire("public/gameboy-apu.js", "gameboy-apu.cjs"));
const SNES = require(copyForRequire("public/snes-offline-wav.js", "snes-offline-wav.cjs"));

const TRACKS = ["kick", "snare", "hat", "bass", "lead", "arp", "noise", "glitch"].map((id) => ({ id }));
const TRACK_IDS = TRACKS.map((track) => track.id);
const SECONDS = 0.9;
const NOTES = [
    { at: 0, duration: 0.4, kind: "kick", soundId: "kick", trackId: "kick", baseTone: 57, freq: 57, pitchRatio: 1, volume: 0.85, pan: 0 },
    { at: 0, duration: 0.5, kind: "bass", soundId: "bass", trackId: "bass", baseTone: 110, freq: 110, pitchRatio: 1, volume: 0.8, pan: 0 },
    { at: 0.16, duration: 0.45, kind: "lead", soundId: "lead", trackId: "lead", baseTone: 440, freq: 440, pitchRatio: 1, volume: 0.72, pan: -0.25 },
    { at: 0.3, duration: 0.25, kind: "snare", soundId: "snare", trackId: "snare", baseTone: 188, freq: 188, pitchRatio: 1, volume: 0.7, pan: 0 },
    { at: 0.44, duration: 0.3, kind: "arp", soundId: "arp", trackId: "arp", baseTone: 660, freq: 660, pitchRatio: 1, volume: 0.62, pan: 0.35 },
    { at: 0.5, duration: 0.25, kind: "hat", soundId: "hat", trackId: "hat", baseTone: 7200, freq: 7200, pitchRatio: 1, volume: 0.5, pan: 0 },
];

// ---- WAV parsing and fingerprint helpers --------------------------------
function parseWav(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const tag = (a, b) => String.fromCharCode(...bytes.slice(a, b));
    if (tag(0, 4) !== "RIFF" || tag(8, 12) !== "WAVE" || tag(12, 16) !== "fmt ") {
        throw new Error("Not a RIFF/WAVE file with a fmt chunk.");
    }
    const audioFormat = view.getUint16(20, true);
    const channels = view.getUint16(22, true);
    const sampleRate = view.getUint32(24, true);
    const bits = view.getUint16(34, true);
    let offset = 12;
    let dataOffset = -1;
    let dataBytes = 0;
    while (offset + 8 <= bytes.length) {
        const id = tag(offset, offset + 4);
        const size = view.getUint32(offset + 4, true);
        if (id === "data") {
            dataOffset = offset + 8;
            dataBytes = Math.min(size, bytes.length - dataOffset);
            break;
        }
        offset += 8 + size + (size % 2);
    }
    if (dataOffset < 0) throw new Error("WAV file has no data chunk.");
    const frameBytes = (bits / 8) * channels;
    return {
        audioFormat,
        channels,
        sampleRate,
        bits,
        dataOffset,
        frames: Math.floor(dataBytes / frameBytes),
        dataBytes,
        view,
        bytes,
    };
}

function wavChannels(wav) {
    const { view, dataOffset, frames, channels } = wav;
    const left = new Float32Array(frames);
    const right = new Float32Array(frames);
    for (let i = 0; i < frames; i += 1) {
        const base = dataOffset + i * channels * 2;
        left[i] = view.getInt16(base, true) / 32768;
        right[i] = view.getInt16(base + (channels > 1 ? 2 : 0), true) / 32768;
    }
    return { left, right };
}

function goertzel(mono, rate, freq) {
    const n = mono.length;
    const k = Math.round((n * freq) / rate);
    const w = (2 * Math.PI * k) / n;
    const coeff = 2 * Math.cos(w);
    let s0 = 0;
    let s1 = 0;
    let s2 = 0;
    for (let i = 0; i < n; i += 1) {
        s0 = mono[i] + coeff * s1 - s2;
        s2 = s1;
        s1 = s0;
    }
    return Math.sqrt(Math.max(0, s1 * s1 + s2 * s2 - coeff * s1 * s2)) / n;
}

const BANDS = [55, 110, 220, 440, 880, 1760, 3520, 7040];

function fingerprintWav(bytes) {
    const wav = parseWav(bytes);
    const { left, right } = wavChannels(wav);
    const mono = new Float32Array(left.length);
    let peak = 0;
    let sum = 0;
    let crossings = 0;
    for (let i = 0; i < mono.length; i += 1) {
        mono[i] = (left[i] + right[i]) * 0.5;
        peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
        sum += mono[i] * mono[i];
        if (
            i > 0 &&
            ((mono[i - 1] <= 0 && mono[i] > 0) || (mono[i - 1] >= 0 && mono[i] < 0))
        ) {
            crossings += 1;
        }
    }
    return {
        sampleRate: wav.sampleRate,
        channels: wav.channels,
        bits: wav.bits,
        seconds: Number((wav.frames / wav.sampleRate).toFixed(4)),
        peak: Number(peak.toFixed(5)),
        rms: Number(Math.sqrt(sum / Math.max(1, mono.length)).toFixed(5)),
        zeroCrossRate: Number((crossings / (mono.length / wav.sampleRate)).toFixed(2)),
        bands: BANDS.map((freq) => Number(goertzel(mono, wav.sampleRate, freq).toFixed(5))),
    };
}

function compareFingerprint(got, want) {
    const diffs = [];
    const compare = (label, value, target, tolerance) => {
        const limit = Math.max(1e-4, Math.abs(target) * tolerance);
        if (!(Math.abs(value - target) <= limit)) {
            diffs.push({ label, got: value, want: target });
        }
    };
    if (got.sampleRate !== want.sampleRate) diffs.push({ label: "sampleRate", got: got.sampleRate, want: want.sampleRate });
    if (got.channels !== want.channels) diffs.push({ label: "channels", got: got.channels, want: want.channels });
    if (got.bits !== want.bits) diffs.push({ label: "bits", got: got.bits, want: want.bits });
    if (Math.abs(got.seconds - want.seconds) > 0.002) diffs.push({ label: "seconds", got: got.seconds, want: want.seconds });
    compare("peak", got.peak, want.peak, 0.06);
    compare("rms", got.rms, want.rms, 0.06);
    compare("zeroCrossRate", got.zeroCrossRate, want.zeroCrossRate, 0.08);
    got.bands.forEach((value, index) => {
        const target = want.bands[index];
        const limit = Math.max(2e-4, Math.abs(target) * 0.12);
        if (!(Math.abs(value - target) <= limit)) {
            diffs.push({ label: "band" + index, got: value, want: target });
        }
    });
    return diffs;
}

// ---- SNES WASM runtime adapter for Node ----------------------------------
async function makeSnesDeps() {
    global.window = global;
    const patchesCopy = copyForRequire("public/sound-patches.js", "sound-patches.cjs");
    const spcCopy = copyForRequire("public/spc-runtime.js", "spc-runtime.cjs");
    require(patchesCopy);
    require(spcCopy);
    const Runtime = global.SpcDspRuntime;
    if (typeof Runtime !== "function") throw new Error("spc-runtime.js did not define SpcDspRuntime.");
    const factoryModule = await import(pathToFileURL(path.join(root, "public/wasm/spc-dsp.js")).href);
    const wasmModule = new WebAssembly.Module(
        fs.readFileSync(path.join(root, "public/wasm/spc-dsp.wasm")),
    );
    // Node cannot fetch a file:// URL inside Emscripten, so hand the compiled
    // module straight to the same SpcDspRuntime methods the browser uses.
    Runtime.prototype.initialize = async function initialize() {
        if (this.instance) return;
        this.module = await factoryModule.default({
            instantiateWasm(imports, done) {
                const instance = new WebAssembly.Instance(wasmModule, imports);
                done(instance);
                return instance.exports;
            },
        });
        this.instance = this.module._spc_dsp_create();
        this.ramPointer = this.module._spc_dsp_ram(this.instance);
        if (!this.instance || !this.ramPointer) {
            throw new Error("The SPC700 S-DSP core could not start.");
        }
    };
    return {
        SpcDspRuntime: Runtime,
        patchBank: global.GhettochipPatchBank,
    };
}

// ---- Render every system --------------------------------------------------
const SYSTEMS = [
    "snes_sdsp",
    "nes_2a03",
    "gb_dmg",
    ...RC.SUPPORTED,
];

async function renderAll() {
    const snesDeps = await makeSnesDeps();
    const renders = {};
    for (const systemId of SYSTEMS) {
        if (systemId === "snes_sdsp") {
            const bytes = await SNES.renderSongWav(NOTES, SECONDS, {
                tracks: TRACKS,
                spc: { master: 0.85, echo: 0.2, adsr: 4 },
                ...snesDeps,
            });
            renders[systemId] = bytes;
        } else if (systemId === "nes_2a03") {
            renders[systemId] = NES.renderSongWav({ notes: NOTES, seconds: SECONDS, master: 0.85 });
        } else if (systemId === "gb_dmg") {
            renders[systemId] = GB.renderSongWav({ notes: NOTES, seconds: SECONDS, master: 0.85 });
        } else {
            renders[systemId] = RC.renderSongWav({
                systemId,
                notes: NOTES,
                seconds: SECONDS,
                master: 0.85,
            });
        }
    }
    return renders;
}

// ---- VGM decoding helpers -------------------------------------------------
function readVgmCommandStream(vgm) {
    const bytes = Buffer.from(vgm.buffer, vgm.byteOffset, vgm.byteLength);
    const magic = bytes.subarray(0, 4).toString("latin1");
    const version = bytes.readUInt32LE(0x08);
    const totalSamples = bytes.readUInt32LE(0x18);
    const dataOffset = bytes.readUInt32LE(0x34);
    let p = 0x34 + (dataOffset || 0);
    let wait = 0;
    const keyOns = [];
    const keyOnFnums = [];
    const fnumHigh = [0, 0, 0, 0, 0, 0, 0, 0];
    const fnumLow = [0, 0, 0, 0, 0, 0, 0, 0];
    const blockFor = [0, 0, 0, 0, 0, 0, 0, 0];
    const fmWrites = [];
    let hasDacBlock = false;
    while (p < bytes.length) {
        const cmd = bytes[p];
        if (cmd === 0x66) break;
        if (cmd === 0x67) {
            hasDacBlock = true;
            const size = bytes.readUInt32LE(p + 3);
            p += 7 + size;
            continue;
        }
        if (cmd === 0x61) { wait += bytes.readUInt16LE(p + 1); p += 3; continue; }
        if (cmd === 0x62) { wait += 735; p += 1; continue; }
        if (cmd === 0x63) { wait += 882; p += 1; continue; }
        if (cmd >= 0x70 && cmd <= 0x7f) { wait += (cmd & 0x0f) + 1; p += 1; continue; }
        if (cmd >= 0x80 && cmd <= 0x8f) { wait += cmd & 0x0f; p += 1; continue; }
        if (cmd === 0x52 || cmd === 0x53) {
            const port = cmd === 0x52 ? 0 : 1;
            const reg = bytes[p + 1];
            const value = bytes[p + 2];
            fmWrites.push({ wait, port, reg, value });
            if (port === 0) {
                if (reg >= 0xa4 && reg <= 0xa6) {
                    const channel = reg - 0xa4;
                    fnumHigh[channel] = value & 0x07;
                    blockFor[channel] = (value >> 3) & 0x07;
                } else if (reg >= 0xa0 && reg <= 0xa2) {
                    fnumLow[reg - 0xa0] = value;
                } else if (reg === 0x28 && (value & 0xf0) !== 0) {
                    const channel = value & 0x07;
                    const fnum = ((fnumHigh[channel] & 0x07) << 8) | fnumLow[channel];
                    keyOns.push({ wait, channel });
                    keyOnFnums.push({ wait, channel, fnum, block: blockFor[channel] });
                }
            }
            p += 3;
            continue;
        }
        if (cmd === 0x54) {
            const reg = bytes[p + 1];
            const value = bytes[p + 2];
            fmWrites.push({ wait, port: 1, reg, value });
            if (reg === 0x08 && (value & 0x78) !== 0) {
                keyOns.push({ wait, channel: value & 0x07, ym2151: true });
            }
            p += 3;
            continue;
        }
        if (cmd === 0xe0) { p += 5; continue; }
        if (cmd === 0x90 || cmd === 0x91) { p += 4; continue; } // DAC stream control
        if (cmd === 0x50) { p += 2; continue; }
        // Unknown command: stop instead of guessing its length.
        break;
    }
    return {
        magic,
        version,
        totalSamples,
        wait,
        keyOns,
        keyOnFnums,
        fmWrites,
        hasDacBlock,
    };
}

// ---- Main -----------------------------------------------------------------
(async () => {
    console.log("systems-wav: rendering " + SYSTEMS.length + " chip systems...");
    const renders = await renderAll();
    const goldenPath = path.join(__dirname, "golden-systems.json");
    const golden = UPDATE || !fs.existsSync(goldenPath)
        ? { song: { seconds: SECONDS, tracks: TRACK_IDS, notes: NOTES }, systems: {} }
        : JSON.parse(fs.readFileSync(goldenPath, "utf8"));

    check("golden suite covers all sixteen systems", SYSTEMS.length === 16, SYSTEMS);

    for (const systemId of SYSTEMS) {
        const bytes = renders[systemId];
        const wav = parseWav(bytes);
        check(
            "WAV header is stereo 16-bit 44.1 kHz: " + systemId,
            wav.audioFormat === 1 && wav.channels === 2 && wav.bits === 16 && wav.sampleRate === RATE,
            { format: wav.audioFormat, channels: wav.channels, bits: wav.bits, rate: wav.sampleRate },
        );
        // Renderers keep a short release tail, so the file can run past the
        // requested song length but must never be shorter.
        check(
            "WAV length covers the requested seconds: " + systemId,
            wav.frames / wav.sampleRate >= SECONDS - 0.002 &&
                wav.frames / wav.sampleRate <= SECONDS + 0.25,
            wav.frames / wav.sampleRate,
        );
        const fp = fingerprintWav(bytes);
        check(
            "WAV is audible and not clipped: " + systemId,
            fp.peak > 0.01 && fp.peak <= 1 && fp.rms > 0.002,
            { peak: fp.peak, rms: fp.rms },
        );
        if (UPDATE) {
            golden.systems[systemId] = fp;
            check("golden fingerprint updated: " + systemId, true);
            continue;
        }
        const want = golden.systems[systemId];
        const diffs = want ? compareFingerprint(fp, want) : [{ label: "missing golden entry" }];
        check(
            "golden WAV fingerprint stays stable: " + systemId,
            diffs.length === 0,
            diffs.length ? diffs : fp,
        );
    }

    if (UPDATE) {
        golden.systems = Object.fromEntries(
            SYSTEMS.map((id) => [id, golden.systems[id]]),
        );
        fs.writeFileSync(goldenPath, JSON.stringify(golden, null, 2) + "\n");
        console.log("systems-wav: wrote " + path.relative(process.cwd(), goldenPath));
    }

    // ---- Deterministic repeats --------------------------------------------
    {
        const again = {};
        for (const systemId of ["genesis_ym2612", "nes_2a03", "gb_dmg"]) {
            if (systemId === "genesis_ym2612") {
                again[systemId] = RC.renderSongWav({ systemId, notes: NOTES, seconds: SECONDS, master: 0.85 });
            } else if (systemId === "nes_2a03") {
                again[systemId] = NES.renderSongWav({ notes: NOTES, seconds: SECONDS, master: 0.85 });
            } else {
                again[systemId] = GB.renderSongWav({ notes: NOTES, seconds: SECONDS, master: 0.85 });
            }
            const a = renders[systemId];
            const b = again[systemId];
            let same = a.length === b.length;
            for (let i = 0; same && i < a.length; i += 101) {
                if (a[i] !== b[i]) same = false;
            }
            check("WAV render is deterministic: " + systemId, same, { a: a.length, b: b.length });
        }
    }

    // ---- Live core vs WAV parity (RetroChips systems) ----------------------
    // Play the same lead note (440 Hz) once through the live core and once
    // through the offline WAV renderer, then compare loudness and pitch band.
    for (const systemId of RC.SUPPORTED) {
        const live = RC.CHIP_SPECS[systemId].create();
        live.program(0, {
            kind: "lead",
            category: "tone",
            freq: 440,
            volume: 0.8,
            pan: 0,
        });
        const liveFrames = Math.round(0.5 * RC.OUTPUT_RATE);
        const liveBuf = live.render(liveFrames);
        if (typeof live.noteOff === "function") live.noteOff(0);
        if (typeof live.reset === "function") live.reset();
        const liveMono = new Float32Array(liveFrames);
        let livePeak = 0;
        for (let i = 0; i < liveFrames; i += 1) {
            liveMono[i] = (liveBuf[i * 2] + liveBuf[i * 2 + 1]) * 0.5;
            livePeak = Math.max(livePeak, Math.abs(liveBuf[i * 2]), Math.abs(liveBuf[i * 2 + 1]));
        }
        const liveRms = Math.sqrt(
            liveMono.reduce((sum, v) => sum + v * v, 0) / Math.max(1, liveMono.length),
        );
        const live440 = goertzel(liveMono, RC.OUTPUT_RATE, 440);
        const live220 = goertzel(liveMono, RC.OUTPUT_RATE, 220);
        const live880 = goertzel(liveMono, RC.OUTPUT_RATE, 880);
        const livePitch = live440 > live220 * 0.5 && live440 > live880 * 0.25;

        const wavBytes = RC.renderSongWav({
            systemId,
            notes: [
                {
                    at: 0,
                    duration: 0.45,
                    kind: "lead",
                    soundId: "lead",
                    trackId: "lead",
                    baseTone: 440,
                    freq: 440,
                    pitchRatio: 1,
                    volume: 0.8,
                    pan: 0,
                },
            ],
            seconds: 0.6,
            master: 0.85,
        });
        const wav = parseWav(wavBytes);
        const { left, right } = wavChannels(wav);
        const mono = new Float32Array(left.length);
        let wavPeak = 0;
        for (let i = 0; i < mono.length; i += 1) {
            mono[i] = (left[i] + right[i]) * 0.5;
            wavPeak = Math.max(wavPeak, Math.abs(left[i]), Math.abs(right[i]));
        }
        const wavRms = Math.sqrt(
            mono.reduce((sum, v) => sum + v * v, 0) / Math.max(1, mono.length),
        );
        const wav440 = goertzel(mono, RATE, 440);
        const wav220 = goertzel(mono, RATE, 220);
        const wav880 = goertzel(mono, RATE, 880);
        const wavPitch = wav440 > wav220 * 0.5 && wav440 > wav880 * 0.25;
        check(
            "live core and WAV share pitch and loudness level: " + systemId,
            livePeak > 0.01 &&
                wavPeak > 0.01 &&
                livePitch &&
                wavPitch &&
                liveRms > 0.002 &&
                wavRms > 0.002 &&
                Math.max(liveRms, wavRms) / Math.min(liveRms, wavRms) < 15 &&
                Math.max(livePeak, wavPeak) / Math.min(livePeak, wavPeak) < 15,
            {
                livePeak: Number(livePeak.toFixed(4)),
                wavPeak: Number(wavPeak.toFixed(4)),
                liveRms: Number(liveRms.toFixed(4)),
                wavRms: Number(wavRms.toFixed(4)),
                live440: Number(live440.toFixed(4)),
                wav440: Number(wav440.toFixed(4)),
            },
        );
    }

    // ---- Decoded VGM output vs the same note ------------------------------
    {
        const vgm = RC.exportVgm({
            systemId: "genesis_ym2612",
            notes: [
                {
                    at: 0,
                    duration: 0.5,
                    kind: "lead",
                    soundId: "lead",
                    trackId: "lead",
                    baseTone: 440,
                    freq: 440,
                    pitchRatio: 1,
                    volume: 0.8,
                    pan: 0,
                },
            ],
            seconds: 0.7,
            gd3: { title: "Parity", author: "Test", game: "Test", system: "Genesis", date: "2027-01-01", ripper: "Test", notes: "" },
        });
        const decoded = readVgmCommandStream(vgm);
        const clock = 7670453;
        const key = decoded.keyOnFnums[0];
        // YM2612 pitch: f = fnum * clock / (144 * 2^(21 - block)).
        const decodedHz = key
            ? (key.fnum * clock) / (144 * Math.pow(2, 21 - key.block))
            : 0;
        check(
            "decoded Genesis VGM encodes A4 440 Hz",
            Math.abs(decodedHz - 440) < 12,
            { decodedHz: Number(decodedHz.toFixed(2)), key, keyOns: decoded.keyOns.length },
        );
        check(
            "decoded Genesis VGM waits and key-ons match the song",
            decoded.magic === "Vgm " &&
                decoded.version >= 0x171 &&
                decoded.keyOns.length >= 1 &&
                decoded.wait >= Math.floor(0.6 * 44100) &&
                decoded.totalSamples === decoded.wait,
            {
                version: "0x" + decoded.version.toString(16),
                keyOns: decoded.keyOns.length,
                wait: decoded.wait,
                total: decoded.totalSamples,
            },
        );
        const arcade = RC.exportVgm({
            systemId: "arcade_ym2151",
            notes: [
                {
                    at: 0,
                    duration: 0.5,
                    kind: "lead",
                    soundId: "lead",
                    trackId: "lead",
                    baseTone: 440,
                    freq: 440,
                    pitchRatio: 1,
                    volume: 0.8,
                    pan: 0,
                },
            ],
            seconds: 0.7,
            gd3: { title: "Parity", author: "Test", game: "Test", system: "Arcade", date: "2027-01-01", ripper: "Test", notes: "" },
        });
        const arcadeDecoded = readVgmCommandStream(arcade);
        check(
            "decoded Arcade VGM has key-on, waits and matching total samples",
            arcadeDecoded.magic === "Vgm " &&
                arcadeDecoded.keyOns.length >= 1 &&
                arcadeDecoded.wait >= Math.floor(0.6 * 44100) &&
                arcadeDecoded.totalSamples === arcadeDecoded.wait,
            {
                keyOns: arcadeDecoded.keyOns.length,
                wait: arcadeDecoded.wait,
                total: arcadeDecoded.totalSamples,
            },
        );
    }

    fs.rmSync(tmp, { recursive: true, force: true });
    console.log("\n" + passed + " passed, " + failures.length + " failed");
    if (failures.length) {
        console.log("FAILED: " + failures.join("; "));
        process.exit(1);
    }
})().catch((error) => {
    console.error("systems-wav test crashed:", error);
    try {
        fs.rmSync(tmp, { recursive: true, force: true });
    } catch (_error) {}
    process.exit(1);
});
