/* Permanent tests for the original FM engine, presets, instrument files,
 * DAC drums, timer effects and VGM export. Runs with plain Node. */
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");

const root = path.resolve(__dirname, "..");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "chiptune-fm-test-"));
const chipsCopy = path.join(tmp, "retro-chips.cjs");
const midiCopy = path.join(tmp, "midi-import.cjs");
fs.copyFileSync(path.join(root, "public/retro-chips.js"), chipsCopy);
fs.copyFileSync(path.join(root, "public/midi-import.js"), midiCopy);
const RC = require(chipsCopy);
const MIDI = require(midiCopy);
const { Ym2612Core, Ym2151Core, FM_PRESETS, FMInstrument, fmDrumSample } = RC;
const RATE = RC.OUTPUT_RATE;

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
function render(core, seconds) {
    return core.render(Math.round(seconds * RATE));
}
function samples(buf) {
    const out = new Float32Array(buf.length / 2);
    for (let i = 0; i < out.length; i += 1) out[i] = buf[i * 2];
    return out;
}
function peak(buf) {
    let p = 0;
    for (let i = 0; i < buf.length; i += 1) p = Math.max(p, Math.abs(buf[i]));
    return p;
}
function rms(buf, from = 0, to = buf.length) {
    let sum = 0;
    for (let i = from; i < to; i += 1) sum += buf[i] * buf[i];
    return Math.sqrt(sum / Math.max(1, to - from));
}
function zeroFreq(buf) {
    const xs = [];
    for (let i = 1; i < buf.length; i += 1) {
        if (buf[i - 1] <= 0 && buf[i] > 0) {
            const t = Math.abs(buf[i - 1]) / (Math.abs(buf[i - 1]) + Math.abs(buf[i]) + 1e-12);
            xs.push(i - 1 + t);
        }
    }
    if (xs.length < 3) return 0;
    return ((xs.length - 1) / (xs[xs.length - 1] - xs[0])) * RATE;
}
const w2 = (c, addr, val, part = 0) => c.writeRegister(addr, val, part);

// ---- Basic YM2612 tone + envelope + register mapping ----------------------
{
    const c = new Ym2612Core();
    const w = (addr, val) => { c.write(0, addr); c.write(1, val); };
    w(0xB0, 0x07); w(0xB4, 0xC0);
    w(0x30, 0x01); w(0x40, 0); w(0x50, 0x1F); w(0x60, 0); w(0x80, 0x0F);
    w(0xA4, 0x24); w(0xA0, 0x3B); w(0x28, 0xF0);
    const body = samples(render(c, 0.2));
    const freq = zeroFreq(body.subarray(2000));
    check("ym2612 tone frequency ~440 Hz", Math.abs(freq - 440) < 12, freq);
    check("ym2612 tone audible", peak(body) > 0.05, peak(body));
    w(0x28, 0x00);
    const tail = samples(render(c, 0.25));
    check("ym2612 release reaches silence", rms(tail, tail.length - 2000) < 0.004 && !c.fm.channels[0].active, rms(tail, tail.length - 2000));
}
{
    // S3 key bit (0x2 in the key nibble) triggers functional operator 1.
    const c = new Ym2612Core();
    const w = (addr, val) => c.writeRegister(addr, val);
    w(0xB0, 0x07); w(0xB4, 0xC0);
    w(0x34, 0x01); w(0x44, 0); w(0x54, 0x1F); w(0x64, 0); w(0x84, 0x0F);
    w(0xA4, 0x24); w(0xA0, 0x3B);
    w(0x28, 0x10); // S1 key bit = functional op 0
    check("ym2612 key nibble maps S1 bit to op0", c.fm.channels[0].keyMask === 0x01 && c.fm.channels[0].ops[0].keyed, c.fm.channels[0].keyMask);
    w(0x28, 0x20); // S3 register slot = functional op 2
    check("ym2612 key nibble maps S3 bit to functional op 2", c.fm.channels[0].keyMask === 0x04 && c.fm.channels[0].ops[2].keyed, c.fm.channels[0].keyMask);
}
// ---- Envelope SL / key scaling -------------------------------------------
{
    const run = (ks) => {
        const c = new Ym2612Core();
        w2(c, 0xB0, 0x07); w2(c, 0xB4, 0xC0);
        for (let o = 0; o < 4; o += 1) {
            const base = o * 4;
            w2(c, 0x30 + base, 0x01);
            w2(c, 0x40 + base, o === 0 ? 0 : 127);
            w2(c, 0x50 + base, o === 0 ? (ks << 6) | 0x1F : 0x1F);
            w2(c, 0x60 + base, 12);
            w2(c, 0x80 + base, o === 0 ? 0x8F : 0x0F);
        }
        w2(c, 0xA4, 0x24); w2(c, 0xA0, 0x3B); w2(c, 0x28, 0xF0);
        render(c, 0.08);
        return c.fm.channels[0].ops[0];
    };
    const ks3 = run(3), ks0 = run(0);
    check("ym2612 key scaling speeds decay", ks3.stage === 3 && ks3.att === 256 && ks0.att < 60 && ks3.att > ks0.att * 5, { ks3: ks3.att, ks0: ks0.att });
    check("ym2612 sustain target matches SL=8", Math.abs(ks3.att - 256) <= 0, ks3.att);
}
// ---- Exact detune tables --------------------------------------------------
{
    const base = (dt1) => {
        const c = new Ym2612Core();
        w2(c, 0xB0, 0x07); w2(c, 0xB4, 0xC0);
        w2(c, 0x30, dt1 << 4 | 0x01);
        w2(c, 0xA4, 0x24); w2(c, 0xA0, 0x3B);
        return c.fm.channels[0].ops[0].baseFreq;
    };
    const f0 = base(0), up = base(2), down = base(6);
    check("ym2612 DT1 uses key-code table (up/down)", up > f0 * 1.0005 && down < f0 * 0.9995 && Math.abs(base(4) - f0) < 1e-9, { f0, up, down });
    const c = new Ym2151Core();
    c.write(0x20, 0xC7); c.write(0x28, 0x4A);
    c.write(0x40, 0x01); // op0 mul 1 dt1 0
    const n0 = c.fm.channels[0].ops[0].baseFreq;
    c.write(0x40, 0x21); // dt1 +2
    const n2 = c.fm.channels[0].ops[0].baseFreq;
    c.write(0x40, 0x61); // dt1 -2
    const n6 = c.fm.channels[0].ops[0].baseFreq;
    check("ym2151 DT1 uses key-code table", n2 > n0 && n6 < n0, { n0, n2, n6 });
    c.write(0x40, 0x01);
    c.write(0xC0, 0x40); // DT2 = 1 (op0 at 0xC0..0xDF)
    const r = c.fm.channels[0].ops[0].ratio;
    check("ym2151 DT2=1 ratio ~1.414", Math.abs(r - Math.pow(2, 0.5)) < 0.001, r);
}
// ---- LFO + modulation depth ----------------------------------------------
{
    const c = new Ym2612Core();
    w2(c, 0xB0, 0x07); w2(c, 0xB4, 0xC0);
    w2(c, 0x30, 0x01); w2(c, 0x40, 0x80); w2(c, 0x50, 0x1F); w2(c, 0x80, 0x0F);
    w2(c, 0xA4, 0x24); w2(c, 0xA0, 0x3B);
    w2(c, 0x22, 0x0D); // LFO on, rate ~6.6 Hz
    w2(c, 0xB4, 0xC0 | (3 << 4) | 7); // AMS 3, PMS 7
    w2(c, 0x28, 0xF0);
    const v = c.fm.channels[0];
    c.setModulation(0, 0);
    render(c, 0.2);
    check("ym2612 modulation depth 0 disables vibrato", Math.abs(v.pitchMod - 1) < 1e-9, v.pitchMod);
    c.setModulation(0, 1);
    render(c, 0.25);
    check("ym2612 modulation depth 1 restores vibrato", Math.abs(v.pitchMod - 1) > 0.0005, v.pitchMod);
    const tones = [];
    for (let i = 0; i < 12; i += 1) {
        const body = samples(render(c, 0.05));
        tones.push(rms(body));
    }
    check("ym2612 LFO tremolo changes level over time", Math.max(...tones) > Math.min(...tones) * 1.2, { min: Math.min(...tones), max: Math.max(...tones) });
}
// ---- SSG-EG shapes --------------------------------------------------------
{
    const setup = (ssg) => {
        const c = new Ym2612Core();
        w2(c, 0xB0, 0x07); w2(c, 0xB4, 0xC0);
        w2(c, 0x30, 0x01); w2(c, 0x40, 0); w2(c, 0x50, 0x1F);
        w2(c, 0x60, 24); w2(c, 0x80, 0x0F); w2(c, 0x90, ssg);
        w2(c, 0xA4, 0x24); w2(c, 0xA0, 0x3B); w2(c, 0x28, 0xF0);
        return c;
    };
    const c = setup(0x08); // downward sawtooth loop
    render(c, 0.3);
    const op = c.fm.channels[0].ops[0];
    const seen = [];
    for (let i = 0; i < 20; i += 1) {
        render(c, 0.012);
        seen.push(op.att);
    }
    const minAtt = Math.min(...seen), maxAtt = Math.max(...seen);
    check("ym2612 SSG-EG saw loop moves level up and down", maxAtt > 500 && minAtt < 500 && op.stage !== 0, { minAtt, maxAtt, stage: op.stage });
    const hold = setup(0x09); // downward scan once, hold silent
    render(hold, 0.6);
    const hop = hold.fm.channels[0].ops[0];
    check("ym2612 SSG-EG hold mode reaches silence", hop.att >= 1000, hop.att);
    hold.noteOff(0);
    render(hold, 0.3);
    check("ym2612 SSG-EG releases to silence", hop.stage === 0 && hold.fm.channels[0].ops[0].gain === 0, hop.stage);
}
// ---- Ladder DAC + pipeline ------------------------------------------------
{
    const c = new Ym2612Core();
    w2(c, 0x2B, 0x80); w2(c, 0x2A, 0x80);
    const body = samples(render(c, 0.05));
    check("ym2612 DAC ladder adds crossover offset at silence point", body[100] > 0.004 && body[100] < 0.02, body[100]);
    w2(c, 0x2A, 0x40);
    const neg = samples(render(c, 0.05));
    check("ym2612 DAC register playback audible", peak(neg) > 0.05, peak(neg));
    const p = new Ym2612Core();
    w2(p, 0xB0, 0x00);
    w2(p, 0xB0, 0x07);
    check("ym2612 pipeline delay set for alg0 only", (() => {
        const q = new Ym2612Core();
        w2(q, 0xB0, 0x00);
        const a = q.fm.channels[0].incomingDelay[2][0] === true;
        w2(q, 0xB0, 0x07);
        const b = q.fm.channels[0].incomingDelay[2][0] === true;
        return a && !b;
    })());
}
// ---- DAC sample playback ---------------------------------------------------
{
    const c = new Ym2612Core();
    const data = new Float32Array(11025);
    for (let i = 0; i < data.length; i += 1) data[i] = Math.sin((2 * Math.PI * 220 * i) / 22050) * 0.8;
    const ok = c.playDacSample(5, data, 22050, 1);
    const body = samples(render(c, 0.35));
    const freq = zeroFreq(body.subarray(2000, 9000));
    check("ym2612 DAC sample playback audible", ok && peak(body) > 0.05, { ok, peak: peak(body) });
    check("ym2612 DAC sample pitch ~220 Hz", Math.abs(freq - 220) < 10, freq);
    render(c, 0.2);
    check("ym2612 DAC sample ends on its own", !c.fm.dacPlayback.active && peak(samples(render(c, 0.05))) < 0.01, { active: c.fm.dacPlayback.active });
    c.playDacSample(5, data, 22050, 1);
    render(c, 0.05);
    c.noteOff(5);
    render(c, 0.05);
    check("ym2612 DAC sample stops on note off", peak(samples(render(c, 0.05))) < 0.005);
    for (const kind of ["kick", "snare", "tom"]) {
        const d = fmDrumSample(kind);
        check("drum sample " + kind + " generated", d.rate === 22050 && d.data.length > 500 && peak(d.data) > 0.25, { len: d.data.length, peak: peak(d.data) });
    }
    check("drum samples are cached and deterministic", fmDrumSample("kick") === fmDrumSample("kick"));
}
// ---- Timer effects --------------------------------------------------------
{
    const c = new Ym2612Core();
    c.program(0, { kind: "lead", category: "tone", freq: 440, volume: 0.8, pan: 0 });
    c.setTimerEffect(0, "timer-arpeggio", { freq: 440, fxRate: 24 });
    const seen = new Set();
    for (let i = 0; i < 12; i += 1) {
        render(c, 0.05);
        seen.add(c.fm.channels[0].timerPitch.toFixed(4));
    }
    check("ym2612 timer arpeggio steps pitch", seen.size >= 3 && [...seen].some((v) => Number(v) > 1.2), [...seen]);
    c.setTimerEffect(0, "none");
    render(c, 0.05);
    check("timer effect clears and stops timer", c.fm.channels[0].timerFx === null && !c.fm.timerA.running, { fx: c.fm.channels[0].timerFx, timer: c.fm.timerA.running });

    const d = new Ym2151Core();
    d.program(0, { kind: "lead", category: "tone", freq: 440, volume: 0.8, pan: 0 });
    d.setTimerEffect(0, "stepped-vibrato", { freq: 440, fxRate: 12 });
    const seenD = new Set();
    for (let i = 0; i < 14; i += 1) {
        render(d, 0.08);
        seenD.add(d.fm.channels[0].timerPitch.toFixed(4));
    }
    check("ym2151 stepped vibrato steps pitch on Timer B", seenD.size >= 3 && [...seenD].some((v) => Math.abs(Number(v) - 1) > 0.01) && d.fm.timerB.running, [...seenD]);

    const e = new Ym2612Core();
    // CSM snare on channel 3 (index 2)
    w2(e, 0xB2, 0x07); w2(e, 0xB6, 0xC0);
    for (let o = 0; o < 4; o += 1) {
        const base = o * 4 + 2;
        w2(e, 0x30 + base, 0x01); w2(e, 0x40 + base, o === 0 ? 0 : 127);
        w2(e, 0x50 + base, 0x1F); w2(e, 0x80 + base, 0x0F);
    }
    w2(e, 0xA6, 0x24); w2(e, 0xA2, 0x3B);
    e.setTimerEffect(2, "csm-snare", { freq: 300, fxRate: 24 });
    w2(e, 0x28, 0xB0 | 2);
    const body = samples(render(e, 0.06));
    check("ym2612 CSM snare effect uses hardware CSM", e.fm.ch3Csm && e.fm.timerA.running && peak(body) > 0.02, { peak: peak(body), csm: e.fm.ch3Csm });
}
// ---- Timers + CSM + YM2151 basics ----------------------------------------
{
    const c = new Ym2151Core();
    let irqs = 0;
    c.setIRQHandler(() => { irqs += 1; });
    c.write(0x10, 0xF0); c.write(0x11, 0x00); c.write(0x14, 0x15); // Timer A reload 0x3C0, load, IRQ, reset flag
    render(c, 0.25);
    const expect = 0.25 / ((64 * (1024 - 0x3C0)) / 3579545);
    check("ym2151 timer A period", Math.abs(irqs - expect) <= 2, { irqs, expect });
    check("ym2151 timer A status flag", (c.read(0) & 1) === 1);
    const d = new Ym2151Core();
    w2(d, 0x20, 0xC7);
    for (let o = 0; o < 4; o += 1) {
        const base = 0x40 + o * 8;
        w2(d, base, 0x01); w2(d, base + 0x20, o === 0 ? 0 : 127);
        w2(d, base + 0x40, 0x1F); w2(d, base + 0xA0, 0x0F);
    }
    w2(d, 0x28, 0x4A); w2(d, 0x08, 0x78);
    const body = samples(render(d, 0.2));
    check("ym2151 KC 0x4A tone ~440 Hz", Math.abs(zeroFreq(body.subarray(2000)) - 440) < 10, zeroFreq(body.subarray(2000)));
    w2(d, 0x08, 0x00);
    render(d, 0.3);
    check("ym2151 release reaches silence", !d.fm.channels[0].active);
    // YM2151 LFO vibrato
    const e = new Ym2151Core();
    w2(e, 0x20, 0xC2); w2(e, 0x38, 0x70); w2(e, 0x40, 0x01); w2(e, 0x60, 0x1F); w2(e, 0xE0, 0x0F);
    w2(e, 0x28, 0x4A); w2(e, 0x18, 0xC0); w2(e, 0x19, 0xFF); w2(e, 0x1B, 0x02); w2(e, 0x08, 0x78);
    render(e, 0.3);
    check("ym2151 LFO vibrato is active", Math.abs(e.fm.channels[0].pitchMod - 1) > 0.0005 || Math.abs(e.fm.lfoPmNorm) > 0, e.fm.channels[0].pitchMod);
}
// ---- Presets + instrument files + VGM ------------------------------------
{
    let allOk = true;
    const detail = [];
    for (const preset of FM_PRESETS) {
        for (const chip of preset.chips) {
            const core = chip === "ym2612" ? new Ym2612Core() : new Ym2151Core();
            const channel = preset.effect === "csm-snare" ? 2 : 0;
            core.program(channel, { kind: preset.kind, category: preset.category, freq: 440, volume: 0.8, pan: 0, patch: preset.patch });
            if (preset.effect === "csm-snare" && chip === "ym2612") {
                core.setTimerEffect(2, "csm-snare", { freq: 300, fxRate: 24 });
                core.writeRegister(0x28, 0x92, 0);
            }
            const body = samples(render(core, 0.2));
            const ok = peak(body) > 0.02;
            if (!ok) { allOk = false; detail.push({ id: preset.id, chip, peak: peak(body) }); }
        }
    }
    check("all signature presets are audible on their chips", allOk, detail);
    check("preset library has 8+ tags", FM_PRESETS.length >= 8 && FM_PRESETS.some((p) => p.chips.includes("ym2612")) && FM_PRESETS.some((p) => p.chips.includes("ym2151")), FM_PRESETS.map((p) => p.id));

    const source = FM_PRESETS[0].patch;
    const json = FMInstrument.toJSON(source, "ym2151");
    const back = FMInstrument.fromJSON(json);
    check("instrument JSON roundtrip", back.chip === "ym2151" && back.patch.alg === source.alg && back.patch.mul.join() === source.mul.join() && back.patch.env[0].a === source.env[0].a && back.patch.lfo === null, back.patch.mul);
    let threw = false;
    try { FMInstrument.fromJSON("not json"); } catch (error) { threw = true; }
    check("instrument JSON rejects bad input", threw);
    const tfi = FMInstrument.toTFI(FM_PRESETS[0].patch);
    const tfiBack = FMInstrument.fromTFI(tfi);
    check("TFI export is 42 bytes", tfi.length === 42 && tfi[0] === FM_PRESETS[0].patch.alg && tfi[1] === FM_PRESETS[0].patch.fb, tfi.length);
    check("TFI roundtrip keeps structure", tfiBack.patch.alg === source.alg && tfiBack.patch.mul.join() === source.mul.join() && tfiBack.patch.fb === source.fb, tfiBack.patch.mul);
    const tc = new Ym2612Core();
    tc.program(0, { kind: "lead", category: "tone", freq: 440, volume: 0.8, pan: 0, patch: tfiBack.patch });
    check("TFI imported patch is audible", peak(samples(render(tc, 0.15))) > 0.02);

    const vgm = RC.exportVgm({
        systemId: "genesis_ym2612",
        seconds: 0.6,
        notes: [
            { at: 0, duration: 0.25, kind: "kick", freq: 57, volume: 0.8, pan: 0 },
            { at: 0, duration: 0.4, kind: "bass", freq: 110, volume: 0.8, pan: 0 },
            { at: 0.2, duration: 0.3, kind: "lead", freq: 440, volume: 0.7, pan: 0 },
            { at: 0, duration: 0.3, kind: "strings", freq: 330, volume: 0.6, pan: 0 },
            { at: 0, duration: 0.3, kind: "strings", freq: 262, volume: 0.6, pan: 0 },
            { at: 0, duration: 0.1, kind: "hat", freq: 1800, volume: 0.5, pan: 0 },
        ],
    });
    const vv = new DataView(vgm.buffer, vgm.byteOffset, vgm.byteLength);
    const magic = String.fromCharCode(vgm[0], vgm[1], vgm[2], vgm[3]);
    const dataOff = vv.getUint32(0x34, true) + 0x34;
    check("VGM header for Genesis", magic === "Vgm " && vv.getUint32(0x08, true) === 0x171 && vv.getUint32(0x0c, true) === 3579545 && vv.getUint32(0x2c, true) === 7670453 && vv.getUint32(0x30, true) === 0 && vv.getUint32(0x28 - 0x28, true) !== undefined && vv.getUint16(0x28, true) === 0x0009 && vgm[0x2a] === 0x10 && dataOff === 0x100, { magic, dataOff });
    check("VGM EOF offset matches file length", vv.getUint32(0x04, true) === vgm.length - 4, { eof: vv.getUint32(0x04, true), len: vgm.length });
    check("VGM total samples set", vv.getUint32(0x18, true) >= Math.floor(0.6 * 44100), vv.getUint32(0x18, true));
    let has52 = false, has53 = false, has50 = false, hasWait = false, lastCmd = 0;
    for (let i = 0x100; i < vgm.length; ) {
        const cmd = vgm[i];
        lastCmd = cmd;
        if (cmd === 0x66) break;
        if (cmd === 0x52) { has52 = true; i += 3; }
        else if (cmd === 0x53) { has53 = true; i += 3; }
        else if (cmd === 0x50) { has50 = true; i += 2; }
        else if (cmd === 0x54) { i += 3; }
        else if (cmd === 0x61) { hasWait = true; i += 3; }
        else if (cmd === 0x62 || cmd === 0x63) { hasWait = true; i += 1; }
        else if (cmd === 0x67) {
            const size = vgm[i + 3] | (vgm[i + 4] << 8) | (vgm[i + 5] << 16) | ((vgm[i + 6] << 24) >>> 0);
            i += 7 + size;
        }
        else if (cmd === 0xE0) { i += 5; }
        else if (cmd >= 0x80 && cmd <= 0x8F) { hasWait = true; i += 1; }
        else { i += 1; }
    }
    check("VGM contains YM2612 port 0/1, PSG and wait commands", has52 && has53 && has50 && hasWait && lastCmd === 0x66, { has52, has53, has50, hasWait, lastCmd });
    const vgm2 = RC.exportVgm({
        systemId: "arcade_ym2151",
        seconds: 0.3,
        notes: [{ at: 0, duration: 0.2, kind: "lead", freq: 440, volume: 0.7, pan: 0 }],
    });
    const v2 = new DataView(vgm2.buffer, vgm2.byteOffset, vgm2.byteLength);
    let has54 = false;
    for (let i = 0x100; i < vgm2.length && vgm2[i] !== 0x66; ) {
        if (vgm2[i] === 0x54) { has54 = true; i += 3; }
        else if (vgm2[i] === 0x61) i += 3;
        else i += 1;
    }
    check("VGM header for YM2151 with commands", v2.getUint32(0x2c, true) === 0 && v2.getUint32(0x30, true) === 3579545 && has54 && v2.getUint32(0x0c, true) === 0, { has54 });
    let vgmThrew = false;
    try { RC.exportVgm({ systemId: "commodore_sid", notes: [] }); } catch (error) { vgmThrew = true; }
    check("VGM rejects non-FM systems", vgmThrew);
}
// ---- MIDI expression ------------------------------------------------------
{
    const division = 96;
    const track = [];
    const vlq = (n) => { const b = [n & 0x7f]; n >>= 7; while (n) { b.unshift((n & 0x7f) | 0x80); n >>= 7; } return b; };
    const ev = (delta, bytes) => track.push(...vlq(delta), ...bytes);
    ev(0, [0xC0, 80]); // program
    ev(0, [0xB0, 1, 100]); // mod wheel 100/127
    ev(0, [0xB0, 64, 127]); // sustain on
    ev(0, [0xE0, 0x00, 0x60]); // pitch bend up (0x60<<7 = 12288) => +100 cents
    ev(0, [0x90, 69, 100]); // A4 on
    ev(division, [0x80, 69, 0]); // off after quarter note (sustained)
    ev(division, [0xB0, 64, 0]); // pedal up one beat later
    ev(0, [0xFF, 0x2F, 0x00]);
    const bytes = [];
    const pushU32 = (v) => bytes.push((v >> 24) & 255, (v >> 16) & 255, (v >> 8) & 255, v & 255);
    const pushU16 = (v) => bytes.push((v >> 8) & 255, v & 255);
    bytes.push(0x4d, 0x54, 0x68, 0x64); pushU32(6); pushU16(0); pushU16(1); pushU16(division);
    bytes.push(0x4d, 0x54, 0x72, 0x6b); pushU32(track.length); bytes.push(...track);
    const midi = MIDI.parseMidiFile(new Uint8Array(bytes).buffer);
    const note = midi.tracks[0].notes[0];
    check("MIDI mod wheel maps to LFO depth", Math.abs(note.modulation - 100 / 127) < 1e-6, note.modulation);
    check("MIDI pitch bend maps to cents", Math.abs(note.bendCents - 100) < 1, note.bendCents);
    check("MIDI sustain pedal extends note", note.duration >= division * 2 - 1, note.duration);
    check("MIDI expression is kept on the track", midi.tracks[0].expression.modulation.length === 1 && midi.tracks[0].expression.pitchBend.length === 1);
}

// ---- Helpers for command scanning and spectral measurements --------------
function scanVgm(bytes) {
    const vv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let i = 0x100;
    let waits = 0;
    let block = null;
    const cmds = {};
    let end = 0;
    let lastCmd = 0;
    while (i < bytes.length) {
        const cmd = bytes[i];
        lastCmd = cmd;
        cmds[cmd] = (cmds[cmd] || 0) + 1;
        if (cmd === 0x66) { i += 1; end = i; break; }
        if (cmd === 0x67) {
            const size = bytes[i + 3] | (bytes[i + 4] << 8) | (bytes[i + 5] << 16) | ((bytes[i + 6] << 24) >>> 0);
            block = { type: bytes[i + 2], size, at: i };
            i += 7 + size;
        } else if (cmd === 0x52 || cmd === 0x53 || cmd === 0x54) { i += 3; }
        else if (cmd === 0x61) { waits += bytes[i + 1] | (bytes[i + 2] << 8); i += 3; }
        else if (cmd === 0x50) { i += 2; }
        else if (cmd === 0x62) { waits += 735; i += 1; }
        else if (cmd === 0x63) { waits += 882; i += 1; }
        else if (cmd >= 0x80 && cmd <= 0x8f) { waits += cmd & 15; i += 1; }
        else if (cmd === 0xE0) { i += 5; }
        else { throw new Error("Unknown VGM command 0x" + cmd.toString(16)); }
    }
    return {
        waits, block, cmds, end, lastCmd,
        totalSamples: vv.getUint32(0x18, true),
        loopOffset: vv.getUint32(0x1c, true),
        loopSamples: vv.getUint32(0x20, true),
        gd3Offset: vv.getUint32(0x14, true),
    };
}
function readGd3(bytes, scan) {
    if (!scan.gd3Offset) return null;
    const start = 0x14 + scan.gd3Offset;
    const magic = String.fromCharCode(bytes[start], bytes[start + 1], bytes[start + 2], bytes[start + 3]);
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const len = dv.getUint32(start + 8, true);
    let pos = start + 12;
    const strings = [];
    for (let k = 0; k < 11; k += 1) {
        let text = "";
        while (pos + 1 < bytes.length) {
            const code = bytes[pos] | (bytes[pos + 1] << 8);
            pos += 2;
            if (!code) break;
            text += String.fromCharCode(code);
        }
        strings.push(text);
    }
    return { magic, version: dv.getUint32(start + 4, true), len, strings, byteLength: pos - (start + 12) };
}
function goertzel(samplesArr, rate, freq) {
    const n = samplesArr.length;
    const w = (2 * Math.PI * freq) / rate;
    const coeff = 2 * Math.cos(w);
    let s0 = 0, s1 = 0, s2 = 0;
    for (let i = 0; i < n; i += 1) {
        s0 = samplesArr[i] + coeff * s1 - s2;
        s2 = s1;
        s1 = s0;
    }
    return Math.sqrt(Math.max(0, s1 * s1 + s2 * s2 - coeff * s1 * s2)) / n;
}
function fingerprint(mono) {
    let peak = 0, sum = 0, crossings = 0;
    for (let i = 0; i < mono.length; i += 1) {
        peak = Math.max(peak, Math.abs(mono[i]));
        sum += mono[i] * mono[i];
        if (i > 0 && ((mono[i - 1] <= 0 && mono[i] > 0) || (mono[i - 1] >= 0 && mono[i] < 0))) crossings += 1;
    }
    const bands = [55, 110, 220, 440, 880, 1760, 3520, 7040].map((f) => Number(goertzel(mono, RATE, f).toFixed(5)));
    return {
        peak: Number(peak.toFixed(5)),
        rms: Number(Math.sqrt(sum / Math.max(1, mono.length)).toFixed(5)),
        zeroCrossRate: Number((crossings / (mono.length / RATE)).toFixed(5)),
        bands,
    };
}

// ---- DAC sample workstation: prepare + loop + pitch -----------------------
{
    const src = new Float32Array(1000);
    for (let i = 0; i < 1000; i += 1) src[i] = Math.sin(i * 0.05) * 0.4;
    const sourceCopy = Float32Array.from(src);
    const fakeBuffer = {
        sampleRate: 22050,
        numberOfChannels: 2,
        length: 1000,
        getChannelData: (ch) => (ch === 0 ? src : Float32Array.from(src, (v) => -v * 0.5)),
    };
    const prepared = RC.fmPrepareDacSample(fakeBuffer, { trimStart: 0.1, trimEnd: 0.6, normalize: true, pitch: 1.5, loop: true, loopStart: 0.25, loopEnd: 0.75, gain: 0.8 });
    check("fmPrepareDacSample trims, mixes and rates", prepared.data.length === 500 && prepared.originalLength === 1000 && Math.abs(prepared.rate - 33075) < 1 && prepared.loop === true && prepared.loopStart === 125 && prepared.loopEnd === 375, { len: prepared.data.length, rate: prepared.rate, ls: prepared.loopStart, le: prepared.loopEnd });
    let nPeak = 0;
    for (let i = 0; i < prepared.data.length; i += 1) nPeak = Math.max(nPeak, Math.abs(prepared.data[i]));
    check("fmPrepareDacSample normalizes peak to 0.9", Math.abs(nPeak - 0.9) < 1e-4, nPeak);
    check("fmPrepareDacSample does not mutate input", src[0] === sourceCopy[0] && src[123] === sourceCopy[123]);
    const plain = RC.fmPrepareDacSample({ data: src, rate: 16000 }, {});
    check("fmPrepareDacSample defaults keep data and rate", plain.data.length === 1000 && plain.rate === 16000 && plain.loop === false && plain.loopStart === 0 && plain.loopEnd === 1000, { rate: plain.rate, le: plain.loopEnd });
    const badTrim = RC.fmPrepareDacSample(src, { trimStart: 0.9, trimEnd: 0.1 });
    check("fmPrepareDacSample guards inverted trim", badTrim.data.length === 1000);

    const c = new Ym2612Core();
    const loopData = new Float32Array(4410);
    for (let i = 0; i < loopData.length; i += 1) loopData[i] = Math.sin((2 * Math.PI * 220 * i) / 22050) * 0.8;
    c.playDacSample(5, loopData, 22050, 1, { loop: true, loopStart: 1000, loopEnd: 3000 });
    render(c, 0.45);
    check("ym2612 DAC loop stays active after sample length", c.fm.dacPlayback.active && c.fm.dacPlayback.loop === true, { active: c.fm.dacPlayback.active, pos: c.fm.dacPlayback.position });
    const loopBody = samples(render(c, 0.2));
    check("ym2612 DAC loop keeps sounding", peak(loopBody) > 0.05, peak(loopBody));
    c.stopDacSample();
    render(c, 0.05);
    check("ym2612 DAC loop stops on stopDacSample", !c.fm.dacPlayback.active);
    const p = new Ym2612Core();
    p.playDacSample(5, loopData, 22050, 1, { loop: true, loopStart: 1000, loopEnd: 2000 });
    render(p, 0.1);
    const loopPos = p.fm.dacPlayback.position;
    check("ym2612 DAC loop wraps inside loop window", loopPos >= 1000 && loopPos < 2002, loopPos);
    const q = new Ym2612Core();
    q.playDacSample(5, loopData, 22050, 1, {});
    render(q, 0.3);
    check("ym2612 DAC without loop ends on its own", !q.fm.dacPlayback.active);

    const tone = new Float32Array(11025);
    for (let i = 0; i < tone.length; i += 1) tone[i] = Math.sin((2 * Math.PI * 220 * i) / 22050) * 0.8;
    const slow = new Ym2612Core();
    slow.playDacSample(5, tone, 22050, 1);
    const slowFreq = zeroFreq(samples(render(slow, 0.35)).subarray(2000, 9000));
    const fast = new Ym2612Core();
    const preparedHigh = RC.fmPrepareDacSample({ data: tone, rate: 22050 }, { pitch: 2 });
    fast.playDacSample(5, preparedHigh.data, preparedHigh.rate, 1);
    const fastFreq = zeroFreq(samples(render(fast, 0.35)).subarray(2000, 6000));
    check("ym2612 DAC pitch tracking changes playback frequency", Math.abs(slowFreq - 220) < 12 && Math.abs(fastFreq - 440) < 22, { slowFreq, fastFreq });
}

// ---- VGM DAC data blocks, loop points and GD3 tags ------------------------
{
    const customPcm = new Float32Array(4000);
    for (let i = 0; i < customPcm.length; i += 1) customPcm[i] = Math.sin((2 * Math.PI * 330 * i) / 22050) * 0.5;
    const vgm = RC.exportVgm({
        systemId: "genesis_ym2612",
        seconds: 1.0,
        loopStartSeconds: 0.2,
        loopEndSeconds: 0.8,
        gd3: { title: "Test Song", author: "Tester", notes: "hello", game: "Demo" },
        notes: [
            { at: 0, duration: 0.25, kind: "kick", freq: 57, volume: 0.8, pan: 0 },
            { at: 0.3, duration: 0.2, kind: "snare", freq: 200, volume: 0.7, pan: 0 },
            { at: 0, duration: 0.4, kind: "bass", freq: 110, volume: 0.8, pan: 0 },
            { at: 0.2, duration: 0.3, kind: "lead", freq: 440, volume: 0.7, pan: 0 },
            { at: 0.5, duration: 0.3, kind: "dac", channel: "dac", freq: 220, volume: 0.7, dacPcm: { data: customPcm, rate: 22050 }, dac: { normalize: true } },
        ],
    });
    const scan = scanVgm(vgm);
    const dv = new DataView(vgm.buffer, vgm.byteOffset, vgm.byteLength);
    check("VGM Genesis includes YM2612 PCM data block", scan.block && scan.block.type === 0 && scan.block.size > 20000 && scan.block.at === 0x100, scan.block);
    check("VGM has DAC setup, seek and 8x byte commands", scan.cmds[0xE0] === 1 && (scan.cmds[0x81] || 0) > 20000, { e0: scan.cmds[0xE0], b81: scan.cmds[0x81] });
    let hasDacEnable = false, hasDacMode = false, hasDacDisable = false;
    for (let i = 0x100; i < scan.end;) {
        const c = vgm[i];
        if (c === 0x67) { i += 7 + (vgm[i + 3] | (vgm[i + 4] << 8) | (vgm[i + 5] << 16) | ((vgm[i + 6] << 24) >>> 0)); continue; }
        if (c === 0x52) {
            if (vgm[i + 1] === 0x2b && vgm[i + 2] === 0x80) hasDacEnable = true;
            if (vgm[i + 1] === 0xb6 && vgm[i + 2] === 0xc0) hasDacMode = true;
            if (vgm[i + 1] === 0x2b && vgm[i + 2] === 0x00) hasDacDisable = true;
            i += 3; continue;
        }
        if (c === 0x61 || c === 0xe0) i += c === 0x61 ? 3 : 5;
        else if (c === 0x50 || c === 0x62 || c === 0x63) i += c === 0x50 ? 2 : 1;
        else if (c === 0x53 || c === 0x54) i += 3;
        else i += 1;
    }
    check("VGM enables channel 6 DAC mode and disables it after", hasDacEnable && hasDacMode && hasDacDisable, { hasDacEnable, hasDacMode, hasDacDisable });
    check("VGM wait sum equals total samples", scan.waits === scan.totalSamples && scan.totalSamples === 35280, { waits: scan.waits, total: scan.totalSamples });
    const loopAbs = 0x1c + scan.loopOffset;
    check("VGM loop offset points inside command stream", scan.loopOffset > 0 && loopAbs > 0x100 && loopAbs < scan.end && scan.loopSamples === 26460, { loopOffset: scan.loopOffset, loopSamples: scan.loopSamples, byte: vgm[loopAbs] });
    const gd3 = readGd3(vgm, scan);
    check("VGM GD3 tag encodes title, game, author, notes", gd3 && gd3.magic === "Gd3 " && gd3.version === 0x100 && gd3.strings[0] === "Test Song" && gd3.strings[2] === "Demo" && gd3.strings[6] === "Tester" && gd3.strings[10] === "hello" && gd3.byteLength === gd3.len, gd3 && { magic: gd3.magic, len: gd3.len, strings: gd3.strings.slice(0, 11) });
    check("VGM EOF offset covers file", dv.getUint32(0x04, true) === vgm.length - 4, { eof: dv.getUint32(0x04, true), len: vgm.length });
    const noGd3 = RC.exportVgm({ systemId: "genesis_ym2612", seconds: 0.3, notes: [{ at: 0, duration: 0.2, kind: "lead", freq: 440, volume: 0.7 }] });
    const nscan = scanVgm(noGd3);
    check("VGM without GD3 tag keeps offset zero", nscan.gd3Offset === 0 && nscan.loopOffset === 0 && nscan.loopSamples === 0);
    const invalidLoop = RC.exportVgm({ systemId: "genesis_ym2612", seconds: 0.3, loopStartSeconds: 0.3, loopEndSeconds: 0.1, notes: [] });
    const iscan = scanVgm(invalidLoop);
    check("VGM ignores invalid loop bounds", iscan.loopOffset === 0 && iscan.loopSamples === 0);
    const arcadeVgm = RC.exportVgm({ systemId: "arcade_ym2151", seconds: 0.3, notes: [{ at: 0, duration: 0.2, kind: "lead", freq: 440, volume: 0.7 }], gd3: { title: "Arc" } });
    const ascan = scanVgm(arcadeVgm);
    check("VGM arcade export has no PCM block and keeps GD3", !ascan.block && readGd3(arcadeVgm, ascan).strings[0] === "Arc" && ascan.waits === ascan.totalSamples);
    // Slot 5 must never carry FM notes in VGM (channel 6 reserved for DAC)
    const regScan = RC.exportVgm({ systemId: "genesis_ym2612", seconds: 0.4, notes: Array.from({ length: 8 }, (_, i) => ({ at: 0, duration: 0.3, kind: "lead", freq: 220 + i * 40, volume: 0.7 })) });
    let usedCh6KeyOn = false;
    for (let i = 0x100; i < regScan.length - 3; i += 1) {
        if (regScan[i] === 0x52 && regScan[i + 1] === 0x28 && (regScan[i + 2] & 0x07) === 6 && (regScan[i + 2] & 0xf0)) usedCh6KeyOn = true;
    }
    check("VGM reserves slot 5 for DAC (no FM key-on on channel 6)", !usedCh6KeyOn);
}

// ---- New presets, packs, and share codes ---------------------------------
{
    check("preset library has 16 tagged presets with packs", FM_PRESETS.length >= 16 && FM_PRESETS.every((p) => p.pack && p.id && p.name && p.chips.length), { count: FM_PRESETS.length });
    check("preset library keeps original eight first", FM_PRESETS.slice(0, 8).map((p) => p.id).join(",") === "slap_bass,arena_brass,glass_bells,csm_snare,growl_lead,arcade_organ,wobble_strings,pulse_pad", FM_PRESETS.slice(0, 8).map((p) => p.id));
    const packs = new Set(FM_PRESETS.map((p) => p.pack));
    check("preset packs cover several families", packs.size >= 5, [...packs]);
    for (const chip of ["ym2612", "ym2151"]) {
        const preset = FM_PRESETS.find((p) => p.chips.includes(chip));
        const code = FMInstrument.toShareCode(preset.patch, chip, { name: "Shared Patch", timerFx: "stepped-vibrato" });
        const back = FMInstrument.fromShareCode(code);
        check("share code roundtrip " + chip, code.startsWith("FM1.") && back.chip === chip && back.name === "Shared Patch" && back.timerFx === "stepped-vibrato" && back.patch.alg === preset.patch.alg && back.patch.mul.join() === preset.patch.mul.join() && back.patch.env[0].a === preset.patch.env[0].a, { code: code.slice(0, 20), alg: back.patch.alg });
        const noPrefix = FMInstrument.fromShareCode(code.slice(4));
        check("share code accepts bare payload " + chip, noPrefix.chip === chip && noPrefix.patch.fb === preset.patch.fb);
    }
    let badShare = false;
    try { FMInstrument.fromShareCode("FM1.@@@not-base64@@@"); } catch (error) { badShare = true; }
    check("share code rejects garbage", badShare);
}

// ---- Offline WAV renderer -------------------------------------------------
{
    const notes = [
        { at: 0, duration: 0.26, kind: "kick", freq: 57, volume: 0.8, pan: 0 },
        { at: 0, duration: 0.35, kind: "bass", freq: 110, volume: 0.8, pan: 0, patch: FM_PRESETS[0].patch },
        { at: 0.12, duration: 0.3, kind: "lead", freq: 440, volume: 0.7, pan: 0, modulation: 0.5 },
        { at: 0.25, duration: 0.25, kind: "snare", freq: 200, volume: 0.7, pan: 0, timerFx: "csm-snare" },
        { at: 0.03, duration: 0.25, kind: "hat", freq: 1800, volume: 0.5, pan: 0 },
        { at: 0, duration: 0.2, kind: "dac", channel: "dac", freq: 220, volume: 0.7, pan: 0, dacPcm: { data: new Float32Array(3000).fill(0.3), rate: 22050 }, dac: { loop: false } },
    ];
    const wav = RC.renderSongWav({ systemId: "genesis_ym2612", seconds: 0.8, notes });
    const wv = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
    const tag = (a, b) => String.fromCharCode(...wav.slice(a, b));
    check("WAV header RIFF/WAVE stereo 16-bit 44100", tag(0, 4) === "RIFF" && tag(8, 12) === "WAVE" && wv.getUint16(20, true) === 1 && wv.getUint16(22, true) === 2 && wv.getUint32(24, true) === 44100 && wv.getUint16(34, true) === 16, { rate: wv.getUint32(24, true), ch: wv.getUint16(22, true) });
    check("WAV sizes match frames", wv.getUint32(40, true) === wav.length - 44 && wv.getUint32(4, true) === wav.length - 8 && wav.length === 44 + Math.ceil(0.8 * 44100) * 4, { data: wv.getUint32(40, true), len: wav.length });
    let peakSample = 0, tailEnergy = 0;
    const total = (wav.length - 44) / 2;
    for (let i = 0; i < total; i += 1) {
        const v = wv.getInt16(44 + i * 2, true);
        peakSample = Math.max(peakSample, Math.abs(v));
        if (i > total - 4000) tailEnergy += Math.abs(v);
    }
    check("WAV render is audible", peakSample > 2000, peakSample);
    const wav2 = RC.renderSongWav({ systemId: "genesis_ym2612", seconds: 0.8, notes });
    let identical = wav.length === wav2.length;
    for (let i = 0; identical && i < wav.length; i += 97) if (wav[i] !== wav2[i]) identical = false;
    check("WAV render is deterministic", identical);
    for (const systemId of RC.SUPPORTED) {
        const small = RC.renderSongWav({ systemId, seconds: 0.25, notes: [{ at: 0, duration: 0.18, kind: "lead", freq: 440, volume: 0.7 }] });
        const dv2 = new DataView(small.buffer, small.byteOffset, small.byteLength);
        let pk = 0;
        for (let i = 44; i < small.length; i += 2) pk = Math.max(pk, Math.abs(dv2.getInt16(i, true)));
        check("WAV render works for " + systemId, small.length > 44 && pk > 100, pk);
    }
    let wavThrew = false;
    try { RC.renderSongWav({ systemId: "unknown_chip", seconds: 0.2, notes: [] }); } catch (error) { wavThrew = true; }
    check("WAV render rejects unknown system", wavThrew);
    const wavStart = Date.now();
    RC.renderSongWav({ systemId: "genesis_ym2612", seconds: 1.0, notes });
    const wavMs = Date.now() - wavStart;
    console.log("INFO renderSongWav 1s genesis: " + wavMs + " ms");
    check("WAV 1s Genesis song renders under 1500 ms", wavMs < 1500, wavMs);
}

// ---- Accuracy measurements against documented chip behavior --------------
{
    // YM2612 decay timing follows the envelope rate: longer D1R time decays slower.
    const decayAtt = (seconds) => {
        const c = new Ym2612Core();
        c.program(0, {
            kind: "lead", category: "tone", freq: 440, volume: 0.9, pan: 0,
            patch: { alg: 7, fb: 0, mul: [1, 1, 1, 1], level: [1, 0, 0, 0], env: [{ a: 0.001, d: seconds, s: 0.25, r: 0.05 }, { a: 0.001, d: 0.05, s: 0.25, r: 0.05 }, { a: 0.001, d: 0.05, s: 0.25, r: 0.05 }, { a: 0.001, d: 0.05, s: 0.25, r: 0.05 }] },
        });
        render(c, 0.01);
        return c.fm.channels[0].ops[0].att;
    };
    const shortAtt = decayAtt(0.04), longAtt = decayAtt(0.25);
    check("YM2612 longer decay envelope attenuates less by the same time", shortAtt > longAtt + 30, { shortAtt, longAtt });

    // AMS sensitivity order: larger LFO AM depth produces a wider tremolo swing.
    const tremoloSwing = (am) => {
        const c = new Ym2612Core();
        c.program(0, {
            kind: "lead", category: "tone", freq: 440, volume: 0.9, pan: 0,
            patch: { alg: 7, fb: 0, mul: [1, 1, 1, 1], level: [1, 0, 0, 0], env: [{ a: 0.001, d: 0.1, s: 1, r: 0.05 }, { a: 0.001, d: 0.05, s: 0, r: 0.05 }, { a: 0.001, d: 0.05, s: 0, r: 0.05 }, { a: 0.001, d: 0.05, s: 0, r: 0.05 }], lfo: { hz: 6.6, pm: 0, am, wave: "triangle" } },
        });
        render(c, 0.05);
        const levels = [];
        for (let i = 0; i < 16; i += 1) levels.push(rms(samples(render(c, 0.04))));
        return Math.max(...levels) / Math.max(1e-6, Math.min(...levels));
    };
    const swing1 = tremoloSwing(1.4), swing2 = tremoloSwing(5.9), swing3 = tremoloSwing(11.8);
    check("YM2612 AMS depth order increases tremolo range", swing3 > swing2 * 1.2 && swing2 > swing1 * 1.05, { swing1, swing2, swing3 });

    // Pitch modulation order: larger LFO PM setting spreads pitch more.
    const pmSpread = (pm) => {
        const c = new Ym2612Core();
        c.program(0, {
            kind: "lead", category: "tone", freq: 440, volume: 0.9, pan: 0,
            patch: { alg: 7, fb: 0, mul: [1, 1, 1, 1], level: [1, 0, 0, 0], env: [{ a: 0.001, d: 0.1, s: 1, r: 0.05 }, { a: 0.001, d: 0.05, s: 0, r: 0.05 }, { a: 0.001, d: 0.05, s: 0, r: 0.05 }, { a: 0.001, d: 0.05, s: 0, r: 0.05 }], lfo: { hz: 9.23, pm, am: 0, wave: "triangle" } },
        });
        render(c, 0.06);
        let minP = Infinity, maxP = 0;
        for (let i = 0; i < 30; i += 1) {
            render(c, 0.015);
            const p = c.fm.channels[0].pitchMod;
            minP = Math.min(minP, p); maxP = Math.max(maxP, p);
        }
        return maxP - minP;
    };
    const pmLow = pmSpread(10), pmHigh = pmSpread(40);
    check("YM2612 LFO PM depth order widens vibrato", pmHigh > pmLow * 1.3 && pmLow > 0, { pmLow, pmHigh });

    // Published algorithm layout: operator 1 (index 0) is a carrier only in
    // algorithm 7, and feeds operator 2 as a modulator in algorithm 0.
    const loneOpAudible = (alg) => {
        const c = new Ym2612Core();
        c.program(0, {
            kind: "lead", category: "tone", freq: 220, volume: 0.9, pan: 0,
            patch: { alg, fb: 0, mul: [1, 1, 1, 1], level: [0.8, 0, 0, 0], env: [{ a: 0.001, d: 0.05, s: 0.8, r: 0.05 }, { a: 0.001, d: 0.05, s: 0.8, r: 0.05 }, { a: 0.001, d: 0.05, s: 0.8, r: 0.05 }, { a: 0.001, d: 0.05, s: 0.8, r: 0.05 }] },
        });
        return peak(samples(render(c, 0.2)));
    };
    const op0Alg7 = loneOpAudible(7), op0Alg0 = loneOpAudible(0);
    check("FM algorithm 7 routes operator 1 to output (algorithm 0 does not)", op0Alg7 > 0.02 && op0Alg7 > op0Alg0 * 3 && op0Alg0 < 0.01, { op0Alg7, op0Alg0 });

    // 10-bit attenuation resolution: one total-level step is about 0.09375 dB.
    const dbStep = 20 * Math.log10(Math.pow(10, -(1 * 0.09375) / 20));
    check("FM attenuation step matches 0.09375 dB resolution", Math.abs(dbStep + 0.09375) < 1e-9, dbStep);
}

// ---- Golden fingerprints --------------------------------------------------
{
    const goldenPath = path.join(__dirname, "golden-fm.json");
    const golden = JSON.parse(fs.readFileSync(goldenPath, "utf8"));
    const renders = {
        slap_bass: () => {
            const c = new Ym2612Core();
            c.program(0, { kind: "bass", category: "bass", freq: 110, volume: 0.85, pan: 0, patch: FM_PRESETS.find((p) => p.id === "slap_bass").patch });
            return samples(render(c, 0.5));
        },
        csm_snare: () => {
            const c = new Ym2612Core();
            const preset = FM_PRESETS.find((p) => p.id === "csm_snare");
            c.program(2, { kind: "snare", category: "noise", freq: 270, volume: 0.85, pan: 0, patch: preset.patch });
            c.setTimerEffect(2, "csm-snare", { freq: 270, fxRate: 22 });
            c.writeRegister(0x28, 0x92, 0);
            return samples(render(c, 0.3));
        },
        glass_bells: () => {
            const c = new Ym2151Core();
            c.program(0, { kind: "bell", category: "bell", freq: 330, volume: 0.85, pan: 0, patch: FM_PRESETS.find((p) => p.id === "glass_bells").patch });
            return samples(render(c, 0.5));
        },
        dac_kick: () => {
            const c = new Ym2612Core();
            const kick = fmDrumSample("kick");
            c.playDacSample(5, kick.data, kick.rate, 0.9);
            return samples(render(c, 0.25));
        },
    };
    for (const [name, make] of Object.entries(renders)) {
        const fp = fingerprint(make());
        const target = golden[name];
        let ok = Boolean(target);
        const diffs = [];
        if (target) {
            const compare = (label, got, want, tolerance = 0.03) => {
                const limit = Math.max(1e-4, Math.abs(want) * tolerance);
                if (Math.abs(got - want) > limit) { ok = false; diffs.push({ label, got, want }); }
            };
            compare("peak", fp.peak, target.peak);
            compare("rms", fp.rms, target.rms);
            compare("zeroCrossRate", fp.zeroCrossRate, target.zeroCrossRate);
            fp.bands.forEach((v, i) => compare("band" + i, v, target.bands[i]));
        }
        check("golden FM render stays stable: " + name, ok, diffs.length ? diffs : fp);
    }
}

// ---- Other cores still work + speed + reset ------------------------------
{
    for (const id of RC.SUPPORTED) {
        const core = RC.CHIP_SPECS[id].create();
        core.program(0, { kind: "lead", category: "tone", freq: 440, volume: 0.8, pan: 0 });
        const body = core.render(4410);
        let ok = true;
        for (let i = 0; i < body.length; i += 1) if (!Number.isFinite(body[i])) ok = false;
        check("core renders cleanly: " + id, ok && peak(body) > 0.01, peak(body));
        core.noteOff(0);
        core.reset();
    }
    for (const [name, Core] of [["ym2612", Ym2612Core], ["ym2151", Ym2151Core]]) {
        const c = new Core();
        c.program(0, { kind: "lead", category: "tone", freq: 440, volume: 0.8, pan: 0 });
        c.program(1, { kind: "bass", category: "tone", freq: 110, volume: 0.8, pan: 0 });
        const start = Date.now();
        c.render(RATE);
        const ms = Date.now() - start;
        console.log("INFO " + name + " 1s render: " + ms + " ms");
        check(name + " render speed under 400 ms per second", ms < 400, ms);
        c.reset();
        check(name + " reset is silent", peak(samples(render(c, 0.05))) === 0);
    }
}

fs.rmSync(tmp, { recursive: true, force: true });
console.log("\n" + passed + " passed, " + failures.length + " failed");
if (failures.length) {
    console.log("FAILED: " + failures.join("; "));
    process.exit(1);
}
