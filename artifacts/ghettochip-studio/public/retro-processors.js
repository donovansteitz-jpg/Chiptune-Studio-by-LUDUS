(function (root, factory) {
    if (typeof module === "object" && module.exports) {
        module.exports = factory();
    } else {
        root.GhettochipRetroProcessors = factory();
    }
})(typeof self !== "undefined" ? self : this, function () {
    "use strict";

    const PROCESSORS = Object.freeze({
        none: {
            name: "OFF · CLEAN SOURCE",
            family: "BYPASS",
            description: "Leave the source sample unchanged.",
            rate: 32000,
            bits: 16,
            shape: "clean",
            noise: 0,
            drive: 0,
        },
        nes_2a03: {
            name: "NES · 2A03",
            family: "NINTENDO",
            description: "8-bit pulse/noise character with hard digital stepping.",
            rate: 15900,
            bits: 8,
            shape: "pulse",
            noise: 0.012,
            drive: 0.04,
        },
        gameboy_lr35902: {
            name: "GAME BOY · LR35902",
            family: "NINTENDO",
            description: "Thin 4-channel handheld texture with compact 4-bit depth.",
            rate: 1048576 / 64,
            bits: 4,
            shape: "handheld",
            noise: 0.018,
            drive: 0.02,
        },
        snes_sdsp: {
            name: "SNES · S-DSP",
            family: "NINTENDO",
            description: "BRR-aware 16-bit sample tone for the native SPC path.",
            rate: 32000,
            bits: 12,
            shape: "snes",
            noise: 0.004,
            drive: 0.015,
        },
        genesis_ym2612: {
            name: "GENESIS · YM2612",
            family: "SEGA",
            description: "6-operator FM edge with a bright, compressed midrange.",
            rate: 53267,
            bits: 9,
            shape: "fm",
            noise: 0.006,
            drive: 0.12,
        },
        sms_sn76489: {
            name: "MASTER SYSTEM · SN76489",
            family: "SEGA",
            description: "Variable-clock square wave with buzzy 10-bit tone steps.",
            rate: 22372,
            bits: 10,
            shape: "square",
            noise: 0.01,
            drive: 0.08,
        },
        pc_engine_huc6280: {
            name: "PC ENGINE · HuC6280",
            family: "NEC",
            description: "Six-voice wavetable gloss with a rounded 5-bit floor.",
            rate: 3579545 / 112,
            bits: 8,
            shape: "wavetable",
            noise: 0.008,
            drive: 0.05,
        },
        commodore_sid: {
            name: "C64 · SID",
            family: "COMMODORE",
            description: "Resonant 6581-style grit with analog-looking foldback.",
            rate: 44100,
            bits: 10,
            shape: "sid",
            noise: 0.018,
            drive: 0.2,
        },
        atari_pokey: {
            name: "ATARI · POKEY",
            family: "ATARI",
            description: "Clock-divided arcade noise and metallic 8-bit grit.",
            rate: 15720,
            bits: 8,
            shape: "pokey",
            noise: 0.03,
            drive: 0.1,
        },
        ay38910: {
            name: "MSX / ZX · AY-3-8910",
            family: "GENERAL INSTRUMENT",
            description: "Three-channel square texture with a crunchy 8-bit floor.",
            rate: 17734,
            bits: 8,
            shape: "square",
            noise: 0.014,
            drive: 0.07,
        },
        arcade_ym2151: {
            name: "ARCADE · YM2151",
            family: "YAMAHA FM",
            description: "Eight-channel FM bite for coin-op leads and basses.",
            rate: 55555,
            bits: 10,
            shape: "fm",
            noise: 0.008,
            drive: 0.16,
        },
        gamegear_sn76489: {
            name: "GAME GEAR · SN76489",
            family: "SEGA",
            description: "Stereo PSG spread with glassy square tones and crisp noise.",
            rate: 22372,
            bits: 10,
            shape: "square",
            noise: 0.01,
            drive: 0.08,
        },
        ngpc_t6w28: {
            name: "NEO GEO POCKET COLOR · T6W28",
            family: "SNK",
            description: "Wide stereo square crunch with a compact handheld edge.",
            rate: 19200,
            bits: 9,
            shape: "handheld",
            noise: 0.012,
            drive: 0.06,
        },
        wonderswan_wsc: {
            name: "WONDERSWAN · ASWAN",
            family: "BANDAI",
            description: "Four-voice 4-bit wavetable texture with a rounded stereo image.",
            rate: 24000,
            bits: 8,
            shape: "wavetable",
            noise: 0.008,
            drive: 0.05,
        },
        lynx_mikey: {
            name: "ATARI LYNX · MIKEY",
            family: "ATARI",
            description: "LFSR-shifted metallic dirt with sharp 4-bit steps.",
            rate: 16000,
            bits: 8,
            shape: "pokey",
            noise: 0.028,
            drive: 0.12,
        },
        famicom_vrc6: {
            name: "FAMICOM · VRC6",
            family: "KONAMI",
            description: "Bright pulse channels plus buzzy sawtooth expansion bite.",
            rate: 27965,
            bits: 8,
            shape: "square",
            noise: 0.01,
            drive: 0.1,
        },
        atari_tia: {
            name: "ATARI 2600 · TIA",
            family: "ATARI",
            description: "Raw two-channel polynomial buzz with coarse divider grit.",
            rate: 15700,
            bits: 4,
            shape: "pokey",
            noise: 0.03,
            drive: 0.14,
        },
    });

    function clamp(value, min, max) {
        return Math.max(min, Math.min(max, value));
    }

    function hashNoise(index, seed) {
        let value = (index * 1103515245 + seed * 12345 + 1013904223) >>> 0;
        value ^= value >>> 13;
        value = Math.imul(value, 1274126177) >>> 0;
        return ((value / 0xffffffff) * 2) - 1;
    }

    function processorIds() {
        return Object.keys(PROCESSORS);
    }

    function processorProfile(id) {
        return PROCESSORS[id] || PROCESSORS.none;
    }

    function sanitizeSettings(settings = {}) {
        const chip = PROCESSORS[settings.chip] ? settings.chip : "none";
        return {
            chip,
            character: clamp(Number(settings.character) || 0, 0, 1),
            clock: clamp(Number(settings.clock) || 0, 0, 1),
            mix: clamp(Number(settings.mix) || 0, 0, 1),
        };
    }

    function shapeSample(value, phase, profile, character) {
        switch (profile.shape) {
            case "pulse":
                return Math.sign(Math.sin(phase * Math.PI * 2) || value) *
                    (Math.abs(value) * (0.7 + character * 0.3));
            case "square":
                return Math.sign(value || Math.sin(phase * Math.PI * 2)) *
                    Math.min(1, Math.abs(value) * (1.3 + character));
            case "handheld":
                return Math.tanh(value * (1.4 + character * 5));
            case "fm":
                return Math.sin(Math.asin(clamp(value, -1, 1)) * (1.2 + character * 5));
            case "wavetable":
                return Math.sin((value + Math.sin(phase * Math.PI * 2) * character * 0.14) * Math.PI);
            case "sid": {
                const folded = Math.abs(((value + 1) % 2) - 1) * 2 - 1;
                return folded * (1 - character * 0.25) + value * character * 0.25;
            }
            case "pokey":
                return value * (0.72 + Math.abs(Math.sin(phase * Math.PI * 13)) * 0.28);
            case "snes":
                return value + Math.sin(phase * Math.PI * 2) * character * 0.025;
            default:
                return value;
        }
    }

    function renderRetroPcm(pcm, settings = {}) {
        const options = sanitizeSettings(settings);
        if (options.chip === "none" || options.mix <= 0) return pcm;
        const profile = PROCESSORS[options.chip];
        const output = new Float32Array(pcm.length);
        const inputRate = 32000;
        const effectiveRate = profile.rate * (0.72 + options.clock * 0.56);
        const holdFrames = Math.max(1, Math.round(inputRate / effectiveRate));
        const levels = Math.max(2, 2 ** Math.max(2, profile.bits - Math.round(options.character * 2)));
        let held = 0;
        for (let index = 0; index < pcm.length; index += 1) {
            if (index % holdFrames === 0) {
                held = pcm[index] || 0;
            }
            const phase = (index % Math.max(1, holdFrames * 16)) / Math.max(1, holdFrames * 16);
            const shaped = shapeSample(held, phase, profile, options.character);
            const noisy = shaped + hashNoise(index, profile.bits) * profile.noise * options.character;
            const quantized = Math.round(noisy * levels) / levels;
            const wet = clamp(quantized * (1 + profile.drive * options.character), -1, 1);
            output[index] = clamp(
                (pcm[index] || 0) * (1 - options.mix) + wet * options.mix,
                -1,
                1,
            );
        }
        return output;
    }

    return {
        processorIds,
        processorProfile,
        sanitizeSettings,
        renderRetroPcm,
    };
});