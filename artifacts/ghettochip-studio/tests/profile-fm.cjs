/* Small CPU profile for the FM engine and offline renderer.
 * Run with: node artifacts/ghettochip-studio/tests/profile-fm.cjs */
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const root = path.resolve(__dirname, "..");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "chiptune-fm-profile-"));
const copy = path.join(tmp, "retro-chips.cjs");
fs.copyFileSync(path.join(root, "public/retro-chips.js"), copy);
const RC = require(copy);
const { Ym2612Core, Ym2151Core, FM_PRESETS, fmDrumSample } = RC;
const RATE = RC.OUTPUT_RATE;

function time(label, fn) {
    const start = process.hrtime.bigint();
    const result = fn();
    const ms = Number(process.hrtime.bigint() - start) / 1e6;
    let peak = 0;
    if (result && result.length) {
        for (let i = 0; i < result.length; i += Math.max(1, Math.floor(result.length / 4000))) {
            peak = Math.max(peak, Math.abs(result[i] || 0));
        }
    }
    console.log(label.padEnd(38), ms.toFixed(1).padStart(8), "ms", "peak", peak.toFixed(4));
    return ms;
}

const fm = new Ym2612Core();
const note = (freq, ch) => fm.program(ch, { kind: "lead", category: "tone", freq, volume: 0.7, pan: 0, patch: FM_PRESETS[0].patch });
[110, 138.6, 164.8, 220, 277.2, 329.6].forEach((f, i) => note(f, i));
time("YM2612 6-voice FM 1s", () => fm.render(RATE));

const loop = new Ym2612Core();
const tone = new Float32Array(22050);
for (let i = 0; i < tone.length; i += 1) tone[i] = Math.sin((2 * Math.PI * 220 * i) / 22050) * 0.8;
loop.playDacSample(5, tone, 22050, 0.9, { loop: true, loopStart: 4000, loopEnd: 18000 });
time("YM2612 DAC loop sample 1s", () => loop.render(RATE));

const ladder = new Ym2612Core();
ladder.write(0, 0x2b); ladder.write(1, 0x80);
ladder.write(0, 0x2a); ladder.write(1, 0x80);
time("YM2612 ladder DAC silence 1s", () => ladder.render(RATE));

const ym2151 = new Ym2151Core();
for (let i = 0; i < 8; i += 1) {
    ym2151.program(i, { kind: "lead", category: "tone", freq: 110 * (i + 1), volume: 0.6, pan: 0, patch: FM_PRESETS[1].patch });
}
time("YM2151 8-voice FM 1s", () => ym2151.render(RATE));

const notes = [
    { at: 0, duration: 0.4, kind: "kick", freq: 57, volume: 0.8 },
    { at: 0, duration: 0.45, kind: "bass", freq: 110, volume: 0.8, patch: FM_PRESETS[0].patch },
    { at: 0.1, duration: 0.4, kind: "lead", freq: 440, volume: 0.7, patch: FM_PRESETS[1].patch },
    { at: 0.25, duration: 0.35, kind: "snare", freq: 200, volume: 0.7 },
    { at: 0.05, duration: 0.3, kind: "hat", freq: 1800, volume: 0.5 },
    { at: 0.15, duration: 0.3, kind: "dac", channel: "dac", freq: 220, volume: 0.7, dacPcm: { data: Float32Array.from(tone.subarray(0, 8000)), rate: 22050 } },
];
time("renderSongWav 2s Genesis song", () => RC.renderSongWav({ systemId: "genesis_ym2612", seconds: 2.0, notes }));

const drum = fmDrumSample("snare");
let ok = drum.data.length > 0 && Number.isFinite(drum.rate);
console.log("profile completed:", ok ? "ok" : "bad sample");
fs.rmSync(tmp, { recursive: true, force: true });
