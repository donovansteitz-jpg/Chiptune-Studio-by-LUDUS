/*
 * Extra retro sound chip models for Chiptune Studio.
 *
 * Original implementations written for this project. They cover the systems
 * listed in the storefront catalog that do not have a dedicated backend yet:
 *
 *   - SN76489 (Sega Master System): 3 square tones + noise, 16-step volume
 *   - AY-3-8910 (MSX / ZX Spectrum): 3 square tones, noise, envelope
 *   - POKEY (Atari 8-bit): 4 channels, pure tone + polynomial distortion
 *   - HuC6280 (PC Engine): 6 wavetable channels, 5-bit volume, stereo, noise
 *   - SID 6581 (Commodore 64): 3 voices, ADSR, 23-bit noise, resonant filter
 *   - YM2612 + SN76489 (Sega Genesis): 4-operator FM + PSG
 *   - YM2151 (arcade): 8-channel 4-operator FM with stereo output
 *
 * Every core renders stereo PCM at 44,100 Hz. The shared browser pool renders
 * ahead into the same `spc-pcm-output` AudioWorklet queue used by the S-DSP,
 * DMG, and 2A03 backends and resamples to the browser audio rate. No third-party
 * emulator code, ROMs, or copyrighted sample data are included.
 */
(function (root, factory) {
    if (typeof module === "object" && module.exports) {
        module.exports = factory();
    } else {
        root.RetroChips = factory();
    }
})(typeof self !== "undefined" ? self : this, function () {
    "use strict";

    const OUTPUT_RATE = 44100;
    const TAU = Math.PI * 2;
    const SUB = 4;

    function clamp(value, min, max) {
        return value < min ? min : value > max ? max : value;
    }

    // ------------------------------------------------------------------------
    // Shared patch and track routing helpers
    // ------------------------------------------------------------------------

    const SUSTAINED_KINDS = [
        "bass",
        "lead",
        "organ",
        "strings",
        "brass",
        "reed",
        "flute",
        "pad",
    ];
    const NOISE_KINDS = ["snare", "hat", "clap", "shaker", "rim", "fx"];
    const LOW_KINDS = ["bass", "organ", "strings", "pad", "ensemble"];

    function recipeFor(soundId) {
        return typeof window !== "undefined" &&
            window.GhettochipPatchBank &&
            typeof window.GhettochipPatchBank.recipeFor === "function"
            ? window.GhettochipPatchBank.recipeFor(soundId)
            : null;
    }

    function channelKindFor(soundId, trackId) {
        const recipe = recipeFor(soundId);
        const kind = recipe ? recipe.kind : "";
        const key = `${soundId || ""} ${trackId || ""}`.toLowerCase();
        if (NOISE_KINDS.includes(kind)) return "noise";
        if (kind === "kick") return "kick";
        if (LOW_KINDS.includes(kind)) return "triangle";
        if (kind) return "pulse";
        if (/(snare|hat|clap|shaker|rim|noise|glitch)/.test(key)) return "noise";
        if (/(bass|pad|strings|organ)/.test(key)) return "triangle";
        if (/kick/.test(key)) return "kick";
        return "pulse";
    }

    function attenuationFor(volume) {
        return clamp(Math.round((1 - clamp(Number(volume) || 0, 0, 1)) * 15), 0, 15);
    }

    // ------------------------------------------------------------------------
    // SN76489 — Sega Master System PSG
    // ------------------------------------------------------------------------

    const SN_CLOCK = 3579545; // NTSC Master System / Genesis master clock
    const SN_PSG_CLOCK = SN_CLOCK / 16;
    // 16 attenuation steps in 2 dB increments. Level 15 is treated as silence
    // for note-off gating in the pool; hardware keeps a small residual level.
    const SN_GAIN = Array.from({ length: 16 }, (_, index) =>
        index === 15 ? 0 : Math.pow(10, -(index * 2) / 20),
    );

    class Sn76489 {
        constructor() {
            this.reset();
        }

        reset() {
            this.tone = [0x400, 0x400, 0x400];
            this.volume = [15, 15, 15, 15]; // 4-bit attenuation
            this.noiseControl = 0;
            this.counters = [0, 0, 0, 0];
            this.outputs = [1, 1, 1, 1];
            this.lfsr = 0x8000;
            this.noiseCounter = 0;
            this.latch = 0;
            this.lpL = 0;
            this.lpR = 0;
        }

        write(byte) {
            byte &= 0xff;
            if (byte & 0x80) {
                this.latch = byte;
                const channel = (byte >> 5) & 3;
                const isVolume = (byte >> 4) & 1;
                const low = byte & 0x0f;
                if (isVolume) {
                    this.volume[channel] = low;
                } else if (channel === 3) {
                    this.noiseControl = low & 0x07;
                    this.lfsr = 0x8000;
                } else {
                    this.tone[channel] = ((this.tone[channel] & 0x3f0) | low) & 0x3ff;
                    if (this.tone[channel] === 0) this.tone[channel] = 0x400;
                }
            } else {
                const channel = (this.latch >> 5) & 3;
                const isVolume = (this.latch >> 4) & 1;
                if (isVolume) return;
                if (channel === 3) {
                    this.noiseControl = (byte >> 1) & 0x07;
                    this.lfsr = 0x8000;
                } else {
                    this.tone[channel] =
                        (((byte & 0x3f) << 4) | (this.tone[channel] & 0x0f)) &
                        0x3ff;
                    if (this.tone[channel] === 0) this.tone[channel] = 0x400;
                }
            }
        }

        tonePeriodFor(freq) {
            const hz = clamp(Number(freq) || 440, 27.3, 20000);
            return clamp(Math.round(SN_CLOCK / (32 * hz)), 1, 1023);
        }

        program(channel, info) {
            const volume = attenuationFor(info.volume);
            if (channel === 3) {
                this.volume[3] = volume;
                const hz = clamp(Number(info.freq) || 1800, 40, 30000);
                let rate = 0;
                if (hz < 600) rate = 2;
                else if (hz < 2500) rate = 1;
                const periodic = info.kind === "rim";
                // Noise control: bit 2 selects white noise, bits 1-0 shift rate.
                this.write(0xe0 | ((periodic ? 0 : 1) << 2) | rate);
                this.outputs[3] = 1;
                this.noiseCounter = 0;
                return;
            }
            const period = this.tonePeriodFor(info.freq);
            this.tone[channel] = period;
            this.volume[channel] = volume;
            this.outputs[channel] = 1;
            this.counters[channel] = period;
        }

        setVolume(channel, volume) {
            if (channel >= 0 && channel < 4) {
                this.volume[channel] = attenuationFor(volume);
            }
        }

        setPitch(channel, freq) {
            if (channel === 3) {
                const hz = clamp(Number(freq) || 1800, 40, 30000);
                let rate = 0;
                if (hz < 600) rate = 2;
                else if (hz < 2500) rate = 1;
                this.noiseControl =
                    ((this.noiseControl & 4) | rate) & 0x07;
                return;
            }
            const period = this.tonePeriodFor(freq);
            this.tone[channel] = period;
            this.counters[channel] = period;
        }

        noteOff(channel) {
            if (channel === 3) this.volume[3] = 15;
            else if (channel >= 0 && channel < 3) this.volume[channel] = 15;
        }

        render(frames) {
            const out = new Float32Array(frames * 2);
            const internalRate = OUTPUT_RATE * SUB;
            const cyclesPerSub = SN_PSG_CLOCK / internalRate;
            const outputRate = OUTPUT_RATE;
            const lpAlpha = 1 - Math.exp((-TAU * 10500) / outputRate);
            const masterClockPerSub = SN_CLOCK / internalRate;
            for (let frame = 0; frame < frames; frame += 1) {
                let sum = 0;
                for (let sub = 0; sub < SUB; sub += 1) {
                    for (let c = 0; c < 3; c += 1) {
                        if (this.volume[c] >= 15) continue;
                        let counter = this.counters[c] - cyclesPerSub;
                        const period = this.tone[c] || 0x400;
                        while (counter <= 0) {
                            this.outputs[c] ^= 1;
                            counter += period;
                        }
                        this.counters[c] = counter;
                        sum +=
                            (this.outputs[c] ? 1 : -1) * SN_GAIN[this.volume[c]];
                    }
                    if (this.volume[3] < 15) {
                        const rate = this.noiseControl & 3;
                        // Noise LFSR is clocked from master clock / 512, /1024,
                        // /2048, or twice tone 2's frequency.
                        let periodMaster = 512 << rate;
                        if (rate === 3) {
                            periodMaster = Math.max(1, (this.tone[2] || 0x400) * 16);
                        }
                        this.noiseCounter -= masterClockPerSub;
                        while (this.noiseCounter <= 0) {
                            const feedback =
                                (this.noiseControl & 4) !== 0
                                    ? ((this.lfsr >> 0) ^ (this.lfsr >> 1)) & 1
                                    : this.lfsr & 1;
                            this.lfsr = (this.lfsr >> 1) | (feedback << 15);
                            this.outputs[3] = this.lfsr & 1;
                            this.noiseCounter += periodMaster;
                        }
                        sum +=
                            (this.outputs[3] ? 1 : -1) *
                            SN_GAIN[this.volume[3]];
                    }
                }
                const sample = (sum / SUB) * 0.25;
                this.lpL += lpAlpha * (sample - this.lpL);
                this.lpR = this.lpL;
                out[frame * 2] = this.lpL;
                out[frame * 2 + 1] = this.lpR;
            }
            return out;
        }
    }

    // ------------------------------------------------------------------------
    // AY-3-8910 — MSX / ZX Spectrum PSG
    // ------------------------------------------------------------------------

    const AY_CLOCK = 1789772.5;
    const AY_LEVELS = [
        0, 0.006, 0.011, 0.017, 0.026, 0.04, 0.062, 0.095,
        0.14, 0.205, 0.3, 0.42, 0.57, 0.73, 0.87, 1,
    ];

    class Ay38910 {
        constructor() {
            this.reset();
        }

        reset() {
            this.regs = new Uint8Array(16);
            this.toneCounters = [0, 0, 0];
            this.toneOutputs = [1, 1, 1];
            this.noiseCounter = 0;
            this.noiseOutput = 1;
            this.lfsr = 0x1ffff;
            this.noiseLevel = 0;
            this.envCounter = 0;
            this.envStep = 0;
            this.envLevel = 0;
            this.envAttack = false;
            this.envAlternate = false;
            this.envHold = false;
            this.envContinue = false;
            this.envDone = true;
            this.lp = 0;
        }

        write(reg, value) {
            reg &= 0x0f;
            value &= 0xff;
            this.regs[reg] = value;
            if (reg === 13) {
                this.envContinue = (value & 0x08) !== 0;
                this.envAttack = (value & 0x04) !== 0;
                this.envAlternate = (value & 0x02) !== 0;
                this.envHold = (value & 0x01) !== 0;
                this.envStep = 0;
                this.envDone = false;
                this.envCounter = 0;
                this.envLevel = this.envAttack ? 15 : 0;
            }
        }

        tonePeriods() {
            const r = this.regs;
            return [
                (r[0] | ((r[1] & 0x0f) << 8)) || 1,
                (r[2] | ((r[3] & 0x0f) << 8)) || 1,
                (r[4] | ((r[5] & 0x0f) << 8)) || 1,
            ];
        }

        noisePeriodFor(freq) {
            const hz = clamp(Number(freq) || 1800, 30, 30000);
            return clamp(Math.round(AY_CLOCK / (16 * hz)), 1, 31);
        }

        mixerValue() {
            let mixer = 0xff;
            const periods = this.tonePeriods();
            for (let c = 0; c < 3; c += 1) {
                if (periods[c] > 0 && (this.regs[8 + c] & 0x1f) > 0) {
                    mixer &= ~(1 << c);
                }
            }
            if (this.noiseLevel > 0) mixer &= ~0x20;
            return mixer;
        }

        program(channel, info) {
            const volume = clamp(Math.round(clamp(Number(info.volume) || 0, 0, 1) * 15), 0, 15);
            if (channel === 3) {
                this.write(6, this.noisePeriodFor(info.freq));
                this.noiseLevel = volume;
                this.lfsr = 0x1ffff;
                this.noiseOutput = 1;
                this.noiseCounter = 0;
                this.regs[7] = this.mixerValue();
                return;
            }
            const hz = clamp(Number(info.freq) || 440, 27, 20000);
            const period = clamp(Math.round(AY_CLOCK / (16 * hz)), 1, 4095);
            this.write(channel * 2, period & 0xff);
            this.write(channel * 2 + 1, (period >> 8) & 0x0f);
            this.write(8 + channel, volume & 0x0f);
            this.toneOutputs[channel] = 1;
            this.toneCounters[channel] = period;
            this.regs[7] = this.mixerValue();
        }

        setVolume(channel, volume) {
            const level = clamp(Math.round(clamp(Number(volume) || 0, 0, 1) * 15), 0, 15);
            if (channel === 3) {
                this.noiseLevel = level;
            } else if (channel >= 0 && channel < 3) {
                const fixed = this.regs[8 + channel] & 0x10;
                this.regs[8 + channel] = fixed | level;
            }
            this.regs[7] = this.mixerValue();
        }

        setPitch(channel, freq) {
            if (channel === 3) {
                this.write(6, this.noisePeriodFor(freq));
                return;
            }
            const hz = clamp(Number(freq) || 440, 27, 20000);
            const period = clamp(Math.round(AY_CLOCK / (16 * hz)), 1, 4095);
            this.write(channel * 2, period & 0xff);
            this.write(channel * 2 + 1, (period >> 8) & 0x0f);
            this.toneCounters[channel] = period;
        }

        noteOff(channel) {
            if (channel === 3) this.noiseLevel = 0;
            else if (channel >= 0 && channel < 3) this.regs[8 + channel] = 0;
            this.regs[7] = this.mixerValue();
        }

        envelopeAmplitude() {
            if (this.envDone) return this.envLevel;
            const r = this.regs;
            const period = (r[11] | (r[12] << 8)) || 1;
            const stepCycles = period * 256;
            this.envCounter += AY_CLOCK / (OUTPUT_RATE * SUB);
            while (this.envCounter >= stepCycles) {
                this.envCounter -= stepCycles;
                if (this.envDone) break;
                const raw = this.envAttack ? 15 - this.envStep : this.envStep;
                this.envLevel = raw;
                let next = this.envStep + 1;
                if (next >= 16) {
                    if (this.envHold) {
                        this.envDone = true;
                        return this.envLevel;
                    }
                    next = 0;
                    if (this.envAlternate) this.envAttack = !this.envAttack;
                    if (!this.envContinue) this.envAttack = false;
                }
                this.envStep = next;
            }
            return this.envLevel;
        }

        render(frames) {
            const out = new Float32Array(frames * 2);
            const internalRate = OUTPUT_RATE * SUB;
            const cyclesPerSub = AY_CLOCK / internalRate;
            const lpAlpha = 1 - Math.exp((-TAU * 10000) / OUTPUT_RATE);
            const periods = this.tonePeriods();
            const noisePeriod = (this.regs[6] & 0x1f) || 1;
            for (let frame = 0; frame < frames; frame += 1) {
                let sum = 0;
                for (let sub = 0; sub < SUB; sub += 1) {
                    const mixer = this.regs[7];
                    for (let c = 0; c < 3; c += 1) {
                        // A tone half-period is 8 master clocks per period
                        // step, giving f = clock / (16 * period).
                        let counter =
                            this.toneCounters[c] - cyclesPerSub;
                        const halfPeriod = periods[c] * 8;
                        while (counter <= 0) {
                            this.toneOutputs[c] ^= 1;
                            counter += halfPeriod;
                        }
                        this.toneCounters[c] = counter;
                        const ampReg = this.regs[8 + c];
                        if (mixer & (1 << c)) continue;
                        const level =
                            ampReg & 0x10
                                ? Math.round(this.envelopeAmplitude())
                                : ampReg & 0x0f;
                        if (level <= 0) continue;
                        sum +=
                            (this.toneOutputs[c] ? 1 : -1) *
                            AY_LEVELS[level] *
                            0.22;
                    }
                    this.noiseCounter -= cyclesPerSub;
                    const noiseShiftCycles = noisePeriod * 16;
                    while (this.noiseCounter <= 0) {
                        const feedback =
                            ((this.lfsr >> 0) ^ (this.lfsr >> 3)) & 1;
                        this.lfsr =
                            (this.lfsr >> 1) | (feedback << 16);
                        this.noiseOutput = this.lfsr & 1;
                        this.noiseCounter += noiseShiftCycles;
                    }
                    if (
                        this.noiseLevel > 0 &&
                        !(mixer & 0x20) &&
                        (this.regs[8 + 2] & 0x10) === 0
                    ) {
                        sum +=
                            (this.noiseOutput ? 1 : -1) *
                            AY_LEVELS[this.noiseLevel] *
                            0.22;
                    }
                }
                const sample = sum / SUB;
                this.lp += lpAlpha * (sample - this.lp);
                out[frame * 2] = this.lp;
                out[frame * 2 + 1] = this.lp;
            }
            return out;
        }
    }

    // ------------------------------------------------------------------------
    // POKEY — Atari 8-bit
    // ------------------------------------------------------------------------

    const POKEY_CLOCK = 1789772.5;
    const POKEY_DIVIDER_CLOCK = POKEY_CLOCK / 28; // 63,920 Hz channel base

    function polyStep(state, taps, width) {
        let value = state;
        let feedback = 0;
        let mask = taps;
        while (mask) {
            feedback ^= value & 1;
            value >>= 1;
            mask >>= 1;
        }
        return ((state >> 1) | (feedback << (width - 1))) & ((1 << width) - 1);
    }

    class Pokey {
        constructor() {
            this.reset();
        }

        reset() {
            this.regs = new Uint8Array(16);
            this.divider = [0, 0, 0, 0];
            this.control = [0, 0, 0, 0];
            this.counters = [0, 0, 0, 0];
            this.pure = [1, 1, 1, 1];
            this.poly4 = [0xf, 0xf, 0xf, 0xf];
            this.poly5 = [0x1f, 0x1f, 0x1f, 0x1f];
            this.poly9 = [0x1ff, 0x1ff, 0x1ff, 0x1ff];
            this.poly17 = [0x1ffff, 0x1ffff, 0x1ffff, 0x1ffff];
            this.lp = 0;
        }

        write(reg, value) {
            reg &= 0x0f;
            value &= 0xff;
            this.regs[reg] = value;
            if (reg < 8) {
                const channel = reg >> 1;
                if (reg & 1) this.control[channel] = value;
                else this.divider[channel] = value;
            }
        }

        dividerFor(freq) {
            const hz = clamp(Number(freq) || 440, 15, 32000);
            return clamp(
                Math.round(POKEY_DIVIDER_CLOCK / (2 * hz)) - 1,
                0,
                255,
            );
        }

        distortionFor(kind, category) {
            if (category === "noise") {
                switch (kind) {
                    case "hat":
                        return 0x8; // poly17
                    case "snare":
                        return 0xc; // poly9
                    case "clap":
                        return 0x4; // poly5
                    case "shaker":
                        return 0x0; // poly5
                    case "rim":
                        return 0x7; // combined poly
                    case "fx":
                        return 0x5; // poly9
                    default:
                        return 0x8;
                }
            }
            return 0xa; // pure tone
        }

        program(channel, info) {
            const divider = this.dividerFor(info.freq);
            const volume = clamp(
                Math.round(clamp(Number(info.volume) || 0, 0, 1) * 15),
                0,
                15,
            );
            const mode = this.distortionFor(info.kind, info.category);
            this.divider[channel] = divider;
            this.control[channel] = (mode << 4) | volume;
            this.counters[channel] = (divider + 1) * 28;
            this.pure[channel] = 1;
            this.poly4[channel] = 0xf;
            this.poly5[channel] = 0x1f;
            this.poly9[channel] = 0x1ff;
            this.poly17[channel] = 0x1ffff;
        }

        setVolume(channel, volume) {
            const level = clamp(
                Math.round(clamp(Number(volume) || 0, 0, 1) * 15),
                0,
                15,
            );
            this.control[channel] =
                (this.control[channel] & 0xf0) | level;
        }

        setPitch(channel, freq) {
            const divider = this.dividerFor(freq);
            this.divider[channel] = divider;
            this.counters[channel] = (divider + 1) * 28;
        }

        noteOff(channel) {
            this.control[channel] = this.control[channel] & 0xf0;
        }

        channelOutput(channel) {
            const ctl = this.control[channel];
            const mode = (ctl >> 4) & 0x0f;
            const level = ctl & 0x0f;
            if (level <= 0) return 0;
            let bit = 1;
            switch (mode) {
                case 2:
                case 10:
                    bit = this.pure[channel];
                    break;
                case 3:
                case 11:
                case 15:
                    bit = this.poly4[channel] & 1;
                    break;
                case 0:
                case 4:
                case 12:
                    bit = this.poly5[channel] & 1;
                    break;
                case 1:
                case 5:
                case 9:
                case 13:
                    bit = this.poly9[channel] & 1;
                    break;
                case 6:
                case 8:
                case 14:
                    bit = this.poly17[channel] & 1;
                    break;
                case 7:
                    bit =
                        (this.poly5[channel] ^ this.poly17[channel]) & 1;
                    break;
                default:
                    bit = this.pure[channel];
            }
            return (bit ? 1 : -1) * (level / 15) * 0.24;
        }

        render(frames) {
            const out = new Float32Array(frames * 2);
            const internalRate = OUTPUT_RATE * SUB;
            const cyclesPerSub = POKEY_CLOCK / internalRate;
            const lpAlpha = 1 - Math.exp((-TAU * 9500) / OUTPUT_RATE);
            for (let frame = 0; frame < frames; frame += 1) {
                let sum = 0;
                for (let sub = 0; sub < SUB; sub += 1) {
                    for (let c = 0; c < 4; c += 1) {
                        if ((this.control[c] & 0x0f) === 0) continue;
                        let counter = this.counters[c] - cyclesPerSub;
                        const reload = (this.divider[c] + 1) * 28;
                        while (counter <= 0) {
                            this.pure[c] ^= 1;
                            this.poly4[c] = polyStep(this.poly4[c], 0xc, 4);
                            this.poly5[c] = polyStep(this.poly5[c], 0x14, 5);
                            this.poly9[c] = polyStep(this.poly9[c], 0x110, 9);
                            this.poly17[c] = polyStep(
                                this.poly17[c],
                                0x11010,
                                17,
                            );
                            counter += reload;
                        }
                        this.counters[c] = counter;
                        sum += this.channelOutput(c);
                    }
                }
                const sample = sum / SUB;
                this.lp += lpAlpha * (sample - this.lp);
                out[frame * 2] = this.lp;
                out[frame * 2 + 1] = this.lp;
            }
            return out;
        }
    }

    // ------------------------------------------------------------------------
    // HuC6280 PSG — PC Engine / TurboGrafx-16
    // ------------------------------------------------------------------------

    const HUC_CLOCK = 3579545;
    const HUC_WAVE_LENGTH = 32;
    const HUC_MAX_DIVIDER = 4095;

    function buildHucWave(form) {
        const wave = new Float32Array(HUC_WAVE_LENGTH);
        for (let i = 0; i < HUC_WAVE_LENGTH; i += 1) {
            const phase = i / HUC_WAVE_LENGTH;
            let value;
            switch (form) {
                case "square":
                    value = i < 16 ? 1 : -1;
                    break;
                case "pulse12":
                    value = i < 4 ? 1 : -1;
                    break;
                case "pulse25":
                    value = i < 8 ? 1 : -1;
                    break;
                case "triangle":
                    value =
                        (i < 16 ? i / 15.5 : (31 - i) / 15.5) * 2 - 1;
                    break;
                case "saw":
                    value = (i / 31) * 2 - 1;
                    break;
                case "sine":
                    value = Math.sin(phase * TAU);
                    break;
                case "bell":
                    value =
                        (Math.sin(phase * TAU) +
                            0.48 * Math.sin(phase * TAU * 3)) /
                        1.48;
                    break;
                case "organ":
                    value =
                        (Math.sin(phase * TAU) +
                            0.5 * Math.sin(phase * TAU * 2) +
                            0.25 * Math.sin(phase * TAU * 3)) /
                        1.75;
                    break;
                default:
                    value = i < 8 ? 1 : -1;
            }
            // The real PSG stores 5-bit waveform samples.
            wave[i] = Math.round(clamp(value, -1, 1) * 15) / 15;
        }
        return wave;
    }

    const HUC_WAVES = {
        square: buildHucWave("square"),
        pulse12: buildHucWave("pulse12"),
        pulse25: buildHucWave("pulse25"),
        triangle: buildHucWave("triangle"),
        saw: buildHucWave("saw"),
        sine: buildHucWave("sine"),
        bell: buildHucWave("bell"),
        organ: buildHucWave("organ"),
    };

    function hucWaveFor(kind) {
        switch (kind) {
            case "bell":
            case "mallet":
                return HUC_WAVES.bell;
            case "bass":
            case "guitar":
            case "piano":
            case "pluck":
                return HUC_WAVES.saw;
            case "organ":
                return HUC_WAVES.organ;
            case "pad":
            case "strings":
            case "ensemble":
                return HUC_WAVES.sine;
            case "flute":
            case "tom":
                return HUC_WAVES.triangle;
            case "reed":
            case "brass":
            case "piano":
                return HUC_WAVES.pulse25;
            default:
                return HUC_WAVES.pulse25;
        }
    }

    class Huc6280 {
        constructor() {
            this.reset();
        }

        reset() {
            this.waves = Array.from(
                { length: 6 },
                () => new Float32Array(HUC_WAVE_LENGTH),
            );
            this.phase = new Float64Array(6);
            this.divider = new Uint16Array(6);
            this.levels = new Uint8Array(6);
            this.noise = new Uint8Array(6);
            this.lfsr = new Uint16Array(6);
            this.panL = new Float32Array(6).fill(1);
            this.panR = new Float32Array(6).fill(1);
            this.lpL = 0;
            this.lpR = 0;
        }

        dividerFor(freq) {
            const hz = clamp(Number(freq) || 440, 27, 20000);
            return clamp(
                Math.round(HUC_CLOCK / (32 * hz)) - 1,
                0,
                HUC_MAX_DIVIDER,
            );
        }

        program(channel, info) {
            const hz = clamp(Number(info.freq) || 440, 27, 20000);
            this.divider[channel] = this.dividerFor(hz);
            this.levels[channel] = clamp(
                Math.round(clamp(Number(info.volume) || 0, 0, 1) * 31),
                0,
                31,
            );
            this.phase[channel] = 0;
            const pan = clamp(Number(info.pan) || 0, -1, 1);
            this.panL[channel] = pan <= 0 ? 1 : 1 - pan;
            this.panR[channel] = pan >= 0 ? 1 : 1 + pan;
            if (channel >= 4 && info.category === "noise") {
                this.noise[channel] = 1;
                this.lfsr[channel] = 0x7fff;
                this.waves[channel] = null;
            } else {
                this.noise[channel] = 0;
                this.waves[channel] = hucWaveFor(info.kind);
            }
        }

        setVolume(channel, volume) {
            this.levels[channel] = clamp(
                Math.round(clamp(Number(volume) || 0, 0, 1) * 31),
                0,
                31,
            );
        }

        setPitch(channel, freq) {
            this.divider[channel] = this.dividerFor(freq);
        }

        noteOff(channel) {
            this.levels[channel] = 0;
        }

        render(frames) {
            const out = new Float32Array(frames * 2);
            const internalRate = OUTPUT_RATE * SUB;
            const lpAlpha = 1 - Math.exp((-TAU * 11000) / OUTPUT_RATE);
            for (let frame = 0; frame < frames; frame += 1) {
                let left = 0;
                let right = 0;
                for (let sub = 0; sub < SUB; sub += 1) {
                    for (let c = 0; c < 6; c += 1) {
                        const level = this.levels[c];
                        if (level <= 0) continue;
                        const hz =
                            HUC_CLOCK / (32 * (this.divider[c] + 1));
                        let sample;
                        if (this.noise[c]) {
                            this.phase[c] += (hz * 8) / internalRate;
                            while (this.phase[c] >= 1) {
                                this.phase[c] -= 1;
                                const feedback =
                                    ((this.lfsr[c] >> 0) ^
                                        (this.lfsr[c] >> 1)) &
                                    1;
                                this.lfsr[c] =
                                    (this.lfsr[c] >> 1) | (feedback << 14);
                            }
                            sample = this.lfsr[c] & 1 ? 1 : -1;
                        } else {
                            const wave = this.waves[c];
                            if (!wave) continue;
                            this.phase[c] +=
                                (hz * HUC_WAVE_LENGTH) / internalRate;
                            if (this.phase[c] >= HUC_WAVE_LENGTH) {
                                this.phase[c] %= HUC_WAVE_LENGTH;
                            }
                            sample = wave[Math.floor(this.phase[c])];
                        }
                        const value = sample * (level / 31) * 0.17;
                        left += value * this.panL[c];
                        right += value * this.panR[c];
                    }
                }
                left /= SUB;
                right /= SUB;
                this.lpL += lpAlpha * (left - this.lpL);
                this.lpR += lpAlpha * (right - this.lpR);
                out[frame * 2] = this.lpL;
                out[frame * 2 + 1] = this.lpR;
            }
            return out;
        }
    }

    // ------------------------------------------------------------------------
    // SID 6581 — Commodore 64
    // ------------------------------------------------------------------------

    const SID_CLOCK = 985248;
    const SID_ATTACK_MS = [
        2, 8, 16, 24, 38, 56, 68, 80, 100, 250, 500, 800, 1000, 3000, 5000,
        8000,
    ];
    const SID_DECAY_CYCLES = [
        9, 32, 63, 95, 149, 220, 267, 313, 392, 977, 1954, 3125, 3907, 11719,
        19531, 31250,
    ];

    function sidWaveBits(kind, category) {
        if (category === "noise") return 0x80;
        if (kind === "kick") return 0x10;
        switch (kind) {
            case "bass":
                return 0x20;
            case "pad":
            case "strings":
            case "ensemble":
                return 0x20;
            case "organ":
                return 0x10;
            case "flute":
            case "reed":
                return 0x40;
            case "bell":
            case "mallet":
            case "arp":
                return 0x40;
            case "guitar":
            case "piano":
            case "pluck":
                return 0x40;
            case "lead":
            case "brass":
                return 0x40;
            default:
                return 0x40;
        }
    }

    function sidPulseWidth(kind) {
        switch (kind) {
            case "bell":
            case "mallet":
                return 0x300;
            case "guitar":
            case "piano":
            case "pluck":
                return 0x200;
            case "brass":
            case "reed":
                return 0x400;
            case "flute":
                return 0x500;
            default:
                return 0x800;
        }
    }

    function sidAdsr(kind, category) {
        if (kind === "kick") return [0, 5, 1, 4];
        if (category === "noise") {
            switch (kind) {
                case "hat":
                    return [0, 2, 0, 3];
                case "snare":
                    return [0, 4, 0, 4];
                case "shaker":
                    return [0, 3, 1, 4];
                case "clap":
                    return [0, 3, 2, 4];
                case "rim":
                    return [0, 2, 0, 3];
                default:
                    return [0, 5, 2, 5];
            }
        }
        switch (kind) {
            case "bass":
                return [0, 4, 11, 4];
            case "organ":
                return [0, 2, 15, 3];
            case "pad":
            case "strings":
            case "ensemble":
                return [5, 7, 12, 8];
            case "piano":
            case "guitar":
            case "pluck":
                return [0, 6, 4, 6];
            case "bell":
            case "mallet":
                return [0, 6, 5, 7];
            case "flute":
                return [4, 5, 13, 5];
            case "brass":
                return [2, 5, 10, 5];
            case "reed":
                return [1, 5, 10, 5];
            case "lead":
                return [1, 4, 9, 5];
            default:
                return [1, 5, 9, 5];
        }
    }

    class Sid6581 {
        constructor() {
            this.reset();
        }

        reset() {
            this.regs = new Uint8Array(0x19);
            this.voices = Array.from({ length: 3 }, () => ({
                phase: 0,
                envState: 4, // off
                envLevel: 0,
                envCounter: 0,
                lfsr: 0x7fffff,
                attackRate: 0,
                decayRate: 0,
                sustainLevel: 0,
                releaseRate: 0,
                gain: 1,
            }));
            this.regs[0x18] = 0x10 | 13; // low-pass mode, default master volume
            this.filterLow = 0;
            this.filterBand = 0;
            this.lpL = 0;
            this.lpR = 0;
        }

        write(reg, value) {
            reg &= 0x1f;
            value &= 0xff;
            const prev = this.regs[reg];
            this.regs[reg] = value;
            if (reg < 21) {
                const channel = (reg / 7) | 0;
                const offset = reg % 7;
                const voice = this.voices[channel];
                if (offset === 4) {
                    const wasGate = (prev & 1) !== 0;
                    const gate = (value & 1) !== 0;
                    if (!wasGate && gate) {
                        voice.envState = 0;
                        voice.envLevel = 0;
                        voice.envCounter = 0;
                    } else if (wasGate && !gate) {
                        voice.envState = 3;
                    }
                } else if (offset === 5) {
                    this.updateAdsr(channel);
                } else if (offset === 6) {
                    this.updateAdsr(channel);
                }
            }
        }

        updateAdsr(channel) {
            const base = channel * 7;
            const voice = this.voices[channel];
            const attack = (this.regs[base + 5] >> 4) & 0x0f;
            const decay = this.regs[base + 5] & 0x0f;
            const sustain = (this.regs[base + 6] >> 4) & 0x0f;
            const release = this.regs[base + 6] & 0x0f;
            const attackCycles = Math.max(
                1,
                SID_ATTACK_MS[attack] * 0.001 * SID_CLOCK,
            );
            voice.attackRate = 255 / attackCycles;
            // SID decay/release period tables count CPU cycles per envelope
            // step; scale to a 0-255 envelope range for this model.
            voice.decayRate = 1 / SID_DECAY_CYCLES[decay];
            voice.releaseRate = 1 / SID_DECAY_CYCLES[release];
            voice.sustainLevel = sustain * 17;
        }

        setMaster(master) {
            const vol = clamp(Math.round(clamp(master, 0, 1) * 15), 0, 15);
            const mode = this.regs[0x18] & 0x70;
            this.regs[0x18] = mode | 0x10 | vol;
        }

        program(channel, info) {
            if (channel < 0 || channel >= 3) return;
            const base = channel * 7;
            const hz = clamp(Number(info.freq) || 440, 20, 20000);
            const freq = clamp(
                Math.round((hz * 16777216) / SID_CLOCK),
                1,
                65535,
            );
            const kind = info.kind || "lead";
            const category = info.category || "pulse";
            const waveform = sidWaveBits(kind, category);
            const pulseWidth = sidPulseWidth(kind);
            const [attack, decay, sustain, release] = sidAdsr(kind, category);
            const filtered = ["bass", "pad", "strings", "ensemble"].includes(
                kind,
            );
            const routes = this.regs[0x17] & 0xf0;
            const routeBit = 0x10 << channel;
            this.write(
                0x17,
                (filtered ? routes | routeBit : routes & ~routeBit) |
                    (this.regs[0x17] & 0x0f),
            );
            this.write(0x18, (this.regs[0x18] & 0x70) | 0x10 | (this.regs[0x18] & 0x0f));
            this.write(base + 0, freq & 0xff);
            this.write(base + 1, (freq >> 8) & 0xff);
            this.write(base + 2, pulseWidth & 0xff);
            this.write(base + 3, (pulseWidth >> 8) & 0x0f);
            this.write(base + 5, ((attack & 0x0f) << 4) | (decay & 0x0f));
            this.write(base + 6, ((sustain & 0x0f) << 4) | (release & 0x0f));
            this.voices[channel].gain = clamp(Number(info.volume) || 0, 0, 1);
            this.voices[channel].phase = 0;
            this.voices[channel].envState = 4;
            this.voices[channel].envLevel = 0;
            this.write(base + 4, waveform & ~0x01);
            this.write(base + 4, waveform | 0x01);
        }

        setVolume(channel, volume) {
            if (channel >= 0 && channel < 3) {
                this.voices[channel].gain = clamp(
                    Number(volume) || 0,
                    0,
                    1,
                );
            }
        }

        setPitch(channel, freq) {
            if (channel < 0 || channel >= 3) return;
            const base = channel * 7;
            const hz = clamp(Number(freq) || 440, 20, 20000);
            const value = clamp(
                Math.round((hz * 16777216) / SID_CLOCK),
                1,
                65535,
            );
            this.write(base + 0, value & 0xff);
            this.write(base + 1, (value >> 8) & 0xff);
        }

        noteOff(channel) {
            if (channel < 0 || channel >= 3) return;
            const base = channel * 7;
            this.write(base + 4, this.regs[base + 4] & ~0x01);
        }

        render(frames) {
            const out = new Float32Array(frames * 2);
            const SUB = 2;
            const internalRate = OUTPUT_RATE * SUB;
            const cyclesPerSub = SID_CLOCK / internalRate;
            const lpAlpha = 1 - Math.exp((-TAU * 12500) / OUTPUT_RATE);
            const cutoff =
                30 +
                (((this.regs[0x16] << 3) | (this.regs[0x15] & 0x07)) *
                    7.2);
            const resonance = this.regs[0x17] & 0x0f;
            const f = clamp(
                2 * Math.sin((Math.PI * Math.min(cutoff, 16000)) / internalRate),
                0.02,
                0.9,
            );
            const q = 1 / (0.7 + (resonance / 15) * 6);
            const mode = (this.regs[0x18] >> 4) & 0x07;
            const master = (this.regs[0x18] & 0x0f) / 15;
            const voiceCount = this.voices.length;
            for (let frame = 0; frame < frames; frame += 1) {
                let direct = 0;
                let filteredInput = 0;
                for (let sub = 0; sub < SUB; sub += 1) {
                    for (let v = 0; v < voiceCount; v += 1) {
                        const voice = this.voices[v];
                        const base = v * 7;
                        const ctl = this.regs[base + 4];
                        if (
                            voice.envState === 4 &&
                            (ctl & 0x01) === 0
                        ) {
                            continue;
                        }
                        const freq =
                            this.regs[base] | (this.regs[base + 1] << 8);
                        const oldPhase = voice.phase;
                        voice.phase =
                            (oldPhase + freq * cyclesPerSub) & 0xffffff;
                        if (ctl & 0x08) {
                            voice.envLevel = 0;
                        }
                        if (voice.envState === 0) {
                            voice.envLevel += voice.attackRate * cyclesPerSub;
                            if (voice.envLevel >= 255) {
                                voice.envLevel = 255;
                                voice.envState = 1;
                            }
                        } else if (voice.envState === 1) {
                            voice.envLevel -= voice.decayRate * cyclesPerSub;
                            if (voice.envLevel <= voice.sustainLevel) {
                                voice.envLevel = voice.sustainLevel;
                                voice.envState = 2;
                            }
                        } else if (voice.envState === 3) {
                            voice.envLevel -= voice.releaseRate * cyclesPerSub;
                            if (voice.envLevel <= 0) {
                                voice.envLevel = 0;
                                voice.envState = 4;
                            }
                        }
                        if (voice.envLevel <= 0) continue;
                        if (
                            ((oldPhase ^ voice.phase) & 0x80000) !== 0
                        ) {
                            const feedback =
                                ((voice.lfsr >> 22) ^
                                    (voice.lfsr >> 17)) &
                                1;
                            voice.lfsr =
                                ((voice.lfsr << 1) | feedback) & 0x7fffff;
                        }
                        let wave = 0;
                        if (ctl & 0x80) {
                            wave = voice.lfsr & 0x400000 ? 1 : -1;
                        } else if (ctl & 0x40) {
                            const pw =
                                this.regs[base + 2] |
                                ((this.regs[base + 3] & 0x0f) << 8);
                            wave = ((voice.phase >> 12) & 0x0fff) < pw ? 1 : -1;
                        } else if (ctl & 0x20) {
                            wave =
                                ((voice.phase >> 12) & 0x0fff) / 2047.5 - 1;
                        } else if (ctl & 0x10) {
                            let tri = (voice.phase >> 11) & 0x0fff;
                            if (voice.phase & 0x800000) tri ^= 0x0fff;
                            wave = tri / 2047.5 - 1;
                        }
                        const value =
                            wave * (voice.envLevel / 255) * voice.gain * 0.62;
                        if (this.regs[0x17] & (0x10 << v)) {
                            filteredInput += value;
                        } else {
                            direct += value;
                        }
                    }
                }
                const input = Math.tanh(filteredInput * 1.35) / 1.35;
                this.filterLow += f * this.filterBand;
                const high = input - this.filterLow - q * this.filterBand;
                this.filterBand += f * high;
                let filtered = 0;
                if (mode & 0x01) filtered += this.filterLow;
                if (mode & 0x02) filtered += this.filterBand;
                if (mode & 0x04) filtered += high;
                const sample =
                    ((direct + filtered) / SUB) * master * 0.55;
                this.lpL += lpAlpha * (sample - this.lpL);
                this.lpR = this.lpL;
                out[frame * 2] = this.lpL;
                out[frame * 2 + 1] = this.lpR;
            }
            return out;
        }
    }

    // ------------------------------------------------------------------------
    // Shared 4-operator FM engine — YM2612 and YM2151
    // ------------------------------------------------------------------------
    //
    // Original clean-room implementation based on public hardware
    // documentation (register maps, clock ratios, envelope rate rules, LFO
    // waveforms, timer periods). The two chips share the operator, envelope
    // and algorithm model and differ in register layout, LFO style, timer
    // clock and output stage.

    const YM2612_CLOCK = 7670453; // NTSC master clock
    const YM2612_SAMPLE_RATE = YM2612_CLOCK / 144; // FM sample clock ~53.27 kHz
    const YM2612_EG_RATE = YM2612_SAMPLE_RATE / 3; // envelope clock
    const YM2151_CLOCK = 3579545;
    const YM2151_SAMPLE_RATE = YM2151_CLOCK / 64; // ~55.93 kHz
    const YM2151_EG_RATE = YM2151_SAMPLE_RATE / 3;

    // 10-bit operator attenuation: one step is 0.09375 dB.
    const FM_ATT_MAX = 1023;
    const FM_ATT_LUT = new Float32Array(FM_ATT_MAX + 1);
    for (let i = 0; i <= FM_ATT_MAX; i += 1) {
        FM_ATT_LUT[i] = Math.pow(10, (-i * 0.09375) / 20);
    }

    // Functional operator order 0-1-2-3 follows the register slot order
    // S1, S3, S2, S4. Connections are the eight standard FM layouts used by
    // the YM2612 and YM2151.
    const FM_ALGORITHMS = [
        { incoming: [[], [0], [1], [2]], carriers: [3] }, // 0: 0 -> 1 -> 2 -> 3
        { incoming: [[], [], [0, 1], [2]], carriers: [3] }, // 1: (0 + 1) -> 2 -> 3
        { incoming: [[], [], [1], [0, 2]], carriers: [3] }, // 2: 0 + (1 -> 2) -> 3
        { incoming: [[], [0], [], [1, 2]], carriers: [3] }, // 3: (0 -> 1) + 2 -> 3
        { incoming: [[], [0], [], [2]], carriers: [1, 3] }, // 4: (0 -> 1) + (2 -> 3)
        { incoming: [[], [0], [0], [0]], carriers: [1, 2, 3] }, // 5: 0 -> 1, 2, 3
        { incoming: [[], [0], [], []], carriers: [1, 2, 3] }, // 6: 0 -> 1, 2, 3 out
        { incoming: [[], [], [], []], carriers: [0, 1, 2, 3] }, // 7: additive
    ];

    // LFO tables from the public YM2612 / YM2151 documentation.
    const FM_YM2612_LFO_HZ = [3.82, 5.33, 5.77, 6.11, 6.6, 9.23, 46.11, 69.22];
    const FM_YM2612_PMS_CENTS = [0, 3.4, 6.7, 10, 14, 20, 40, 80];
    const FM_YM2612_AMS_DB = [0, 1.4, 5.9, 11.8];
    // Envelope-unit scaling for the YM2612 AM sensitivities (1.4/5.9/11.8 dB).
    const FM_YM2612_AMS_SCALE = [0, 0.25, 1, 2];
    // Vibrato shape over the 16 steps of each LFO half-cycle.
    const FM_YM2612_PM_SHAPE = [
        0, 0, 0.34, 0.5, 0.67, 0.67, 0.84, 1, 1, 0.84, 0.67, 0.67, 0.5, 0.34,
        0, 0,
    ];
    const FM_YM2151_PMS_CENTS = [0, 5, 10, 20, 50, 100, 400, 700];
    const FM_YM2151_AMS_DB = [0, 23.90625, 47.8125, 95.625];
    const FM_LFO_WAVES = { saw: 0, square: 1, triangle: 2, noise: 3 };
    const FM_DT2_CENTS = [0, 600, 781, 950];

    // YM2151 key code table. Note codes run from C# (0) to C (14, the last
    // code of the octave); codes 3, 7, 11 and 15 are unused.
    const YM2151_CODE_TO_SEMITONE = [1, 2, 3, 3, 4, 5, 6, 6, 7, 8, 9, 9, 10, 11, 0, 0];
    const YM2151_SEMITONE_TO_CODE = [14, 0, 1, 2, 4, 5, 6, 8, 9, 10, 12, 13];

    // Average attenuation step per envelope clock tick for a 6-bit hardware
    // rate. The low 48 rates use the documented update shifts (2^11 down to
    // 2^0) with fractional pattern rates; rates 48-63 step 2/4/8/16 times
    // faster each group of four.
    function egRateIncrement(rate) {
        if (rate <= 0) return 0;
        if (rate >= 63) return 64;
        const base = rate >> 2;
        const sub = rate & 3;
        const shift = base < 11 ? 11 - base : 0;
        const frac = 0.5 + sub * 0.125;
        const scale = base >= 12 ? 1 << (base - 11) : 1;
        return (frac * scale) / (1 << shift);
    }

    function fmKeyMask(nibble) {
        // Key bits are listed in slot order S1, S2, S3, S4. Operators are
        // stored in register order S1, S3, S2, S4, so the middle bits swap.
        const n = nibble & 0x0f;
        return (n & 0x1) | ((n & 0x4) >> 1) | ((n & 0x2) << 1) | (n & 0x8);
    }

    function fmTlForGain(gain) {
        const g = clamp(Number(gain) || 0, 0, 1);
        if (g <= 0) return 127;
        return clamp(Math.round(-26.6667 * Math.log10(g)), 0, 127);
    }

    function fmSustainLevel(level) {
        const s = clamp(Number(level) || 0, 0, 1);
        if (s <= 0) return 15;
        if (s >= 1) return 0;
        return clamp(Math.round((-20 * Math.log10(s)) / 3), 0, 15);
    }

    function fmNearestIndex(table, value) {
        let best = 0;
        let bestErr = Infinity;
        for (let i = 1; i < table.length; i += 1) {
            const err = Math.abs(Math.log(table[i] / Math.max(value, 0.0001)));
            if (err < bestErr) {
                bestErr = err;
                best = i;
            }
        }
        return best;
    }

    function fmSecondsToRate(seconds, egRate, kind) {
        const target = Math.max(0.0005, Number(seconds) || 0.001);
        const maxValue = kind === "release" ? 16 : 32;
        let best = 1;
        let bestErr = Infinity;
        for (let v = kind === "release" ? 0 : 1; v < maxValue; v += 1) {
            const rate = kind === "release" ? 2 * (2 * v + 1) : 2 * v;
            const k = egRateIncrement(Math.min(63, rate));
            if (!(k > 0)) continue;
            const time =
                kind === "attack" ? 73.6 / (egRate * k) : 1023 / (egRate * k);
            const err = Math.abs(Math.log(time / target));
            if (err < bestErr) {
                bestErr = err;
                best = v;
            }
        }
        return best;
    }

    function fmYm2612Freq(fnum, block) {
        return (
            (fnum & 0x7ff) *
            YM2612_SAMPLE_RATE *
            Math.pow(2, (block & 7) - 21)
        );
    }

    function fmFreqToYm2612(freq) {
        const hz = clamp(Number(freq) || 440, 10, 20000);
        let block = Math.ceil(
            21 + Math.log2(hz / YM2612_SAMPLE_RATE) - Math.log2(2047),
        );
        block = clamp(block, 0, 7);
        let fnum = Math.round((hz * Math.pow(2, 21 - block)) / YM2612_SAMPLE_RATE);
        fnum = clamp(fnum, 0, 2047);
        return {
            block,
            fnum,
            high: ((block & 7) << 3) | ((fnum >> 8) & 7),
            low: fnum & 0xff,
        };
    }

    function fmYm2151Freq(kc, kf) {
        const octave = (kc >> 4) & 7;
        const semitone = YM2151_CODE_TO_SEMITONE[kc & 0x0f] || 0;
        const midi =
            12 * (octave + 1) + semitone + (clamp(kf, 0, 63) / 64);
        return 440 * Math.pow(2, (midi - 69) / 12);
    }

    function fmFreqToYm2151(freq) {
        const hz = clamp(Number(freq) || 440, 17.32, 4186);
        const midi = 69 + 12 * Math.log2(hz / 440);
        const scaled = Math.round(clamp(midi, 13, 96) * 64);
        const octave = clamp(Math.floor(scaled / 768) - 1, 0, 7);
        const rem = scaled - (octave + 1) * 768;
        const semitone = clamp(Math.floor(rem / 64), 0, 11);
        const kf = clamp(rem - semitone * 64, 0, 63);
        const code = YM2151_SEMITONE_TO_CODE[semitone] & 0x0f;
        return {
            kc: ((octave & 7) << 4) | code,
            kf,
            kfReg: (kf & 0x3f) << 2,
        };
    }

    function fmEnv(a, d, s, r, d2) {
        return { a, d, s, r, d2: d2 || 0 };
    }

    // Studio patch bank. `mul: 0` is the hardware x0.5 multiplier; all other
    // multipliers are integers 1-15. Each operator has its own four-stage
    // envelope so modulators and carriers evolve independently. `lfo.pm` is
    // vibrato depth in cents and `lfo.am` is tremolo depth in dB.
    const FM_PATCHES = {
        kick: {
            alg: 4,
            fb: 6,
            mul: [0, 1, 1, 2],
            dt: [0, 0, 0, 0],
            level: [1, 0.95, 0.8, 1],
            env: [
                fmEnv(0.001, 0.08, 0.05, 0.04),
                fmEnv(0.001, 0.2, 0.02, 0.05),
                fmEnv(0.001, 0.06, 0.03, 0.04),
                fmEnv(0.001, 0.24, 0.04, 0.05),
            ],
        },
        lead: {
            alg: 0,
            fb: 5,
            mul: [1, 2, 1, 1],
            dt: [0, 0, 0, 0],
            level: [0.95, 0.85, 0.75, 1],
            env: [
                fmEnv(0.004, 0.07, 0.35, 0.07),
                fmEnv(0.004, 0.1, 0.5, 0.08),
                fmEnv(0.006, 0.13, 0.62, 0.09),
                fmEnv(0.008, 0.16, 0.74, 0.1),
            ],
            lfo: { hz: 6, pm: 14, am: 0 },
        },
        bass: {
            alg: 2,
            fb: 6,
            mul: [2, 1, 1, 1],
            dt: [0, 0, 0, 0],
            level: [0.9, 0.95, 0.8, 1],
            env: [
                fmEnv(0.002, 0.08, 0.3, 0.05),
                fmEnv(0.003, 0.12, 0.45, 0.06),
                fmEnv(0.003, 0.14, 0.52, 0.07),
                fmEnv(0.004, 0.16, 0.55, 0.08),
            ],
        },
        bell: {
            alg: 4,
            fb: 4,
            mul: [1, 3, 2, 5],
            dt: [0, 0, 0, 5],
            level: [0.9, 0.85, 0.8, 0.8],
            env: [
                fmEnv(0.001, 0.24, 0.06, 0.22),
                fmEnv(0.002, 0.42, 0.16, 0.3),
                fmEnv(0.001, 0.18, 0.05, 0.2),
                fmEnv(0.002, 0.38, 0.14, 0.26),
            ],
        },
        mallet: {
            alg: 4,
            fb: 3,
            mul: [1, 4, 2, 7],
            dt: [0, 0, 0, 6],
            level: [0.9, 0.85, 0.75, 0.75],
            env: [
                fmEnv(0.001, 0.16, 0.05, 0.14),
                fmEnv(0.002, 0.32, 0.1, 0.22),
                fmEnv(0.001, 0.12, 0.05, 0.12),
                fmEnv(0.002, 0.3, 0.1, 0.2),
            ],
        },
        piano: {
            alg: 4,
            fb: 3,
            mul: [1, 2, 3, 4],
            dt: [0, 1, 0, 5],
            level: [0.85, 0.8, 0.7, 0.75],
            ks: 2,
            env: [
                fmEnv(0.003, 0.18, 0.1, 0.14),
                fmEnv(0.003, 0.32, 0.18, 0.18),
                fmEnv(0.003, 0.14, 0.08, 0.12),
                fmEnv(0.004, 0.34, 0.2, 0.2),
            ],
        },
        guitar: {
            alg: 4,
            fb: 4,
            mul: [1, 2, 3, 4],
            dt: [0, 0, 0, 0],
            level: [0.9, 0.8, 0.7, 0.75],
            ks: 2,
            env: [
                fmEnv(0.002, 0.16, 0.08, 0.12),
                fmEnv(0.002, 0.28, 0.12, 0.16),
                fmEnv(0.002, 0.12, 0.08, 0.1),
                fmEnv(0.002, 0.3, 0.14, 0.18),
            ],
        },
        organ: {
            alg: 7,
            fb: 0,
            mul: [1, 2, 3, 4],
            dt: [0, 0, 0, 0],
            level: [1, 0.62, 0.42, 0.28],
            env: [
                fmEnv(0.008, 0.05, 0.95, 0.08),
                fmEnv(0.008, 0.05, 0.93, 0.08),
                fmEnv(0.009, 0.05, 0.9, 0.08),
                fmEnv(0.01, 0.06, 0.92, 0.09),
            ],
            lfo: { hz: 6.6, pm: 4, am: 1.4 },
        },
        strings: {
            alg: 5,
            fb: 2,
            mul: [1, 1, 2, 3],
            dt: [0, 3, 0, 5],
            level: [0.8, 0.55, 0.4, 0.3],
            env: [
                fmEnv(0.06, 0.18, 0.7, 0.22),
                fmEnv(0.08, 0.2, 0.82, 0.26),
                fmEnv(0.09, 0.2, 0.82, 0.28),
                fmEnv(0.1, 0.22, 0.8, 0.3),
            ],
            lfo: { hz: 5.8, pm: 10, am: 1.4 },
        },
        pad: {
            alg: 5,
            fb: 2,
            mul: [1, 1, 2, 3],
            dt: [0, 3, 0, 5],
            level: [0.75, 0.55, 0.4, 0.3],
            env: [
                fmEnv(0.1, 0.2, 0.72, 0.26),
                fmEnv(0.12, 0.24, 0.84, 0.3),
                fmEnv(0.13, 0.25, 0.84, 0.32),
                fmEnv(0.14, 0.26, 0.82, 0.34),
            ],
            lfo: { hz: 5.3, pm: 9, am: 1.4 },
        },
        brass: {
            alg: 1,
            fb: 5,
            mul: [2, 1, 2, 1],
            dt: [0, 0, 0, 0],
            level: [0.95, 0.85, 0.8, 1],
            env: [
                fmEnv(0.012, 0.08, 0.55, 0.1),
                fmEnv(0.014, 0.1, 0.6, 0.1),
                fmEnv(0.016, 0.12, 0.7, 0.11),
                fmEnv(0.018, 0.14, 0.76, 0.12),
            ],
            lfo: { hz: 5.8, pm: 6, am: 0 },
        },
        reed: {
            alg: 3,
            fb: 5,
            mul: [1, 2, 3, 1],
            dt: [0, 0, 0, 0],
            level: [0.9, 0.85, 0.7, 1],
            env: [
                fmEnv(0.01, 0.1, 0.55, 0.08),
                fmEnv(0.01, 0.12, 0.68, 0.09),
                fmEnv(0.012, 0.12, 0.7, 0.09),
                fmEnv(0.012, 0.14, 0.74, 0.1),
            ],
            lfo: { hz: 6.1, pm: 8, am: 0 },
        },
        flute: {
            alg: 4,
            fb: 2,
            mul: [1, 2, 1, 3],
            dt: [0, 0, 0, 0],
            level: [0.55, 0.55, 0.42, 0.55],
            env: [
                fmEnv(0.02, 0.1, 0.65, 0.12),
                fmEnv(0.03, 0.12, 0.82, 0.14),
                fmEnv(0.025, 0.1, 0.7, 0.12),
                fmEnv(0.035, 0.12, 0.82, 0.16),
            ],
            lfo: { hz: 6.6, pm: 10, am: 1.4 },
        },
        snare: {
            alg: 1,
            fb: 7,
            mul: [1, 2, 3, 5],
            dt: [0, 2, 0, 5],
            level: [1, 1, 0.9, 1],
            env: [
                fmEnv(0.001, 0.1, 0.03, 0.05),
                fmEnv(0.001, 0.12, 0.02, 0.05),
                fmEnv(0.001, 0.09, 0.03, 0.05),
                fmEnv(0.001, 0.14, 0.02, 0.05),
            ],
        },
        hat: {
            alg: 4,
            fb: 7,
            mul: [1, 2, 3, 4],
            dt: [0, 3, 0, 6],
            level: [1, 0.95, 0.9, 0.85],
            env: [
                fmEnv(0.001, 0.05, 0.01, 0.03),
                fmEnv(0.001, 0.06, 0.01, 0.03),
                fmEnv(0.001, 0.04, 0.01, 0.03),
                fmEnv(0.001, 0.065, 0.01, 0.03),
            ],
        },
        clap: {
            alg: 1,
            fb: 7,
            mul: [1, 2, 3, 4],
            dt: [0, 2, 0, 4],
            level: [1, 1, 0.9, 1],
            env: [
                fmEnv(0.001, 0.08, 0.03, 0.05),
                fmEnv(0.001, 0.1, 0.03, 0.05),
                fmEnv(0.001, 0.075, 0.03, 0.05),
                fmEnv(0.001, 0.11, 0.03, 0.05),
            ],
        },
        shaker: {
            alg: 4,
            fb: 6,
            mul: [1, 2, 3, 4],
            dt: [0, 1, 0, 5],
            level: [1, 0.9, 0.85, 0.8],
            env: [
                fmEnv(0.001, 0.09, 0.02, 0.04),
                fmEnv(0.001, 0.11, 0.02, 0.04),
                fmEnv(0.001, 0.08, 0.02, 0.04),
                fmEnv(0.001, 0.115, 0.02, 0.04),
            ],
        },
        rim: {
            alg: 4,
            fb: 6,
            mul: [1, 3, 4, 7],
            dt: [0, 0, 0, 5],
            level: [1, 0.9, 0.8, 0.9],
            env: [
                fmEnv(0.001, 0.055, 0.01, 0.03),
                fmEnv(0.001, 0.07, 0.01, 0.03),
                fmEnv(0.001, 0.05, 0.01, 0.03),
                fmEnv(0.001, 0.075, 0.01, 0.03),
            ],
        },
        fx: {
            alg: 2,
            fb: 7,
            mul: [1, 2, 3, 2],
            dt: [0, 3, 0, 6],
            level: [1, 0.9, 0.85, 0.9],
            env: [
                fmEnv(0.002, 0.16, 0.15, 0.1),
                fmEnv(0.002, 0.2, 0.15, 0.1),
                fmEnv(0.002, 0.18, 0.15, 0.1),
                fmEnv(0.002, 0.22, 0.15, 0.1),
            ],
        },
        tom: {
            alg: 4,
            fb: 4,
            mul: [0, 1, 2, 2],
            dt: [0, 0, 0, 0],
            level: [0.9, 0.9, 0.7, 0.8],
            env: [
                fmEnv(0.001, 0.2, 0.04, 0.08),
                fmEnv(0.001, 0.26, 0.04, 0.08),
                fmEnv(0.001, 0.18, 0.04, 0.08),
                fmEnv(0.001, 0.28, 0.04, 0.08),
            ],
        },
    };

    function fmPatchFor(kind, category) {
        if (kind && FM_PATCHES[kind]) return FM_PATCHES[kind];
        if (category === "noise") return FM_PATCHES.snare;
        return FM_PATCHES.lead;
    }

    const FM_PATCH_REGISTERS = new WeakMap();

    // Turn a studio patch into hardware register values for one chip. The
    // result is cached per patch and chip family.
    function fmPatchRegisters(patch, family, egRate) {
        let cached = FM_PATCH_REGISTERS.get(patch);
        if (!cached) {
            cached = {};
            FM_PATCH_REGISTERS.set(patch, cached);
        }
        if (cached[family]) return cached[family];
        const alg = FM_ALGORITHMS[patch.alg] || FM_ALGORITHMS[0];
        const lfo = patch.lfo || null;
        const hz = lfo && lfo.hz > 0 ? lfo.hz : 6;
        let lfoOn = false;
        let pms = 0;
        let ams = 0;
        let pmd = 0;
        let amd = 0;
        let lfrq = 0;
        let wave = 2;
        let lfoValue = 0;
        if (family === "ym2612") {
            if (lfo && (lfo.pm > 0 || lfo.am > 0)) {
                let idx = 0;
                let bestErr = Infinity;
                for (let i = 0; i < FM_YM2612_LFO_HZ.length; i += 1) {
                    const err = Math.abs(
                        Math.log(FM_YM2612_LFO_HZ[i] / hz),
                    );
                    if (err < bestErr) {
                        bestErr = err;
                        idx = i;
                    }
                }
                pms =
                    lfo.pm > 0
                        ? fmNearestIndex(FM_YM2612_PMS_CENTS, lfo.pm)
                        : 0;
                ams =
                    lfo.am > 0 ? fmNearestIndex(FM_YM2612_AMS_DB, lfo.am) : 0;
                lfoOn = pms > 0 || ams > 0;
                lfoValue = 0x08 | idx;
            }
        } else if (lfo && (lfo.pm > 0 || lfo.am > 0)) {
            if (lfo.pm > 0) {
                pms = fmNearestIndex(FM_YM2151_PMS_CENTS, lfo.pm);
                pmd = clamp(
                    Math.round(
                        (lfo.pm / FM_YM2151_PMS_CENTS[pms]) * 127,
                    ),
                    1,
                    127,
                );
            }
            if (lfo.am > 0) {
                ams = fmNearestIndex(FM_YM2151_AMS_DB, lfo.am);
                amd = clamp(
                    Math.round((lfo.am / FM_YM2151_AMS_DB[ams]) * 127),
                    1,
                    127,
                );
            }
            lfoOn = pms > 0 || ams > 0;
            lfrq = clamp(
                Math.round((Math.log2(hz / YM2151_CLOCK) + 32) * 16),
                0,
                255,
            );
            wave =
                lfo.wave && FM_LFO_WAVES[lfo.wave] !== undefined
                    ? FM_LFO_WAVES[lfo.wave]
                    : 2;
        }
        const ops = [];
        for (let op = 0; op < 4; op += 1) {
            const env = patch.env[op] || patch.env[0];
            const ks = Array.isArray(patch.ks)
                ? patch.ks[op] || 0
                : patch.ks || 0;
            ops.push({
                mul: clamp(patch.mul[op] | 0, 0, 15),
                dt1: clamp(patch.dt ? patch.dt[op] | 0 : 0, 0, 7),
                dt2: clamp(patch.dt2 ? patch.dt2[op] | 0 : 0, 0, 3),
                tl: fmTlForGain(patch.level[op]),
                ks: clamp(ks | 0, 0, 3),
                ar: fmSecondsToRate(env.a, egRate, "attack"),
                d1r: fmSecondsToRate(env.d, egRate, "decay"),
                d2r: env.d2
                    ? fmSecondsToRate(env.d2, egRate, "decay")
                    : 0,
                sl: fmSustainLevel(env.s),
                rr: fmSecondsToRate(env.r, egRate, "release"),
                amEn: Boolean(
                    lfoOn && lfo.am > 0 && alg.carriers.includes(op),
                ),
            });
        }
        const result = {
            alg: patch.alg & 7,
            fb: clamp(patch.fb | 0, 0, 7),
            ops,
            lfoOn,
            pms,
            ams,
            pmd,
            amd,
            lfrq,
            wave,
            lfoValue,
        };
        cached[family] = result;
        return result;
    }

    class FmEngine {
        constructor(channelCount, options = {}) {
            this.channelCount = channelCount;
            this.family = options.family === "ym2151" ? "ym2151" : "ym2612";
            this.stereo = Boolean(options.stereo);
            this.dacBits = options.dacBits || 9;
            this.onIRQ =
                typeof options.onIRQ === "function" ? options.onIRQ : null;
            this.reset();
        }

        reset() {
            this.sampleRate =
                this.family === "ym2151"
                    ? YM2151_SAMPLE_RATE
                    : YM2612_SAMPLE_RATE;
            this.egRate =
                this.family === "ym2151" ? YM2151_EG_RATE : YM2612_EG_RATE;
            this.addressLatch = 0;
            this.dataBank = 0;
            this.lfoPos = 0;
            this.lfoPmNorm = 0;
            this.lfoStamp = 1;
            this.lfoEnabled = false;
            this.lfoIdx = 0;
            this.lfoAmBase = 63;
            this.lfoAmValue = 0;
            this.lfrq = 0;
            this.pmd = 0;
            this.amd = 0;
            this.lfoWave = 2;
            this.lfoReset = false;
            this.ct = 0;
            this.lfoNoiseStep = -1;
            this.lfoLfsr = 0x5a3c;
            this.lfoNoiseAm = 0;
            this.lfoNoisePm = 0;
            this.timerA = {
                reload: 0,
                remaining: 0,
                running: false,
                enable: false,
                flag: false,
            };
            this.timerB = {
                reload: 0,
                remaining: 0,
                running: false,
                enable: false,
                flag: false,
            };
            this.ch3Special = false;
            this.ch3Csm = false;
            this.csm = false;
            this.csmCh3On = false;
            this.dacEnabled = false;
            this.dacValue = 0x80;
            this.noiseEnable = false;
            this.noiseFreq = 0;
            this.egCarry = 0;
            this.channels = [];
            for (let index = 0; index < this.channelCount; index += 1) {
                this.channels.push(this.createChannel(index));
            }
            for (const voice of this.channels) this.refreshVoice(voice);
        }

        createChannel(index) {
            const isYm = this.family === "ym2612";
            const voice = {
                index,
                active: false,
                algorithm: 0,
                feedback: 0,
                incoming: FM_ALGORITHMS[0].incoming,
                carriers: FM_ALGORITHMS[0].carriers,
                isCarrier: [false, false, false, true],
                carrierCount: 1,
                fbHistory: [0, 0],
                keyMask: 0,
                keyed: [false, false, false, false],
                highLatch: 0,
                fnum: 0,
                block: 0,
                kc: 0x4a,
                kf: 0,
                baseFreq: 440,
                pms: 0,
                ams: 0,
                panL: isYm,
                panR: isYm,
                softPanL: 1,
                softPanR: 1,
                volume: 1,
                volumeTl: 0,
                pitchMod: 1,
                _pmStamp: -1,
                ops: [],
            };
            for (let i = 0; i < 4; i += 1) {
                voice.ops.push({
                    mul: 0,
                    dt1: 0,
                    dt2: 0,
                    tl: 0,
                    ks: 0,
                    ar: 0,
                    d1r: 0,
                    d2r: 0,
                    sl: 0,
                    rr: 0,
                    amEn: false,
                    ssg: 0,
                    stage: 0,
                    att: FM_ATT_MAX,
                    gain: 0,
                    keyed: false,
                    phase: 0,
                    out: 0,
                    baseFreq: 440,
                    ratio: 0.5,
                    extraFnum: 0,
                    extraBlock: 0,
                    extraHigh: 0,
                });
            }
            return voice;
        }

        setAlgorithm(voice, alg) {
            const layout = FM_ALGORITHMS[alg] || FM_ALGORITHMS[0];
            voice.algorithm = alg;
            voice.incoming = layout.incoming;
            voice.carriers = layout.carriers;
            voice.carrierCount = layout.carriers.length;
            const flags = [false, false, false, false];
            for (const c of layout.carriers) flags[c] = true;
            voice.isCarrier = flags;
        }

        refreshVoice(voice) {
            const special =
                this.family === "ym2612" &&
                voice.index === 2 &&
                (this.ch3Special || this.ch3Csm);
            const base =
                this.family === "ym2612"
                    ? fmYm2612Freq(voice.fnum, voice.block)
                    : fmYm2151Freq(voice.kc, voice.kf);
            voice.baseFreq = base;
            for (let i = 0; i < 4; i += 1) {
                const op = voice.ops[i];
                let opBase = base;
                if (special && i < 3) {
                    opBase = fmYm2612Freq(op.extraFnum, op.extraBlock);
                }
                op.baseFreq = opBase;
                const dt1 = op.dt1 & 7;
                const units =
                    dt1 === 0 || dt1 === 4 ? 0 : dt1 < 4 ? dt1 : -(dt1 - 4);
                let cents = units * 3.5;
                if (this.family === "ym2151") {
                    cents += FM_DT2_CENTS[op.dt2 & 3];
                }
                op.ratio =
                    (op.mul === 0 ? 0.5 : op.mul) *
                    Math.pow(2, cents / 1200);
            }
        }

        updatePitchMod(voice) {
            let cents = 0;
            if (this.family === "ym2612") {
                cents =
                    FM_YM2612_PMS_CENTS[voice.pms & 7] * this.lfoPmNorm;
            } else if (this.pmd > 0) {
                cents =
                    FM_YM2151_PMS_CENTS[voice.pms & 7] *
                    (this.pmd / 127) *
                    this.lfoPmNorm;
            }
            voice.pitchMod = cents === 0 ? 1 : Math.pow(2, cents / 1200);
        }

        keyCodeFor(voice) {
            if (this.family === "ym2612") {
                const f = voice.fnum & 0x7ff;
                const block = voice.block & 7;
                const f11 = (f >> 10) & 1;
                const f10 = (f >> 9) & 1;
                const f9 = (f >> 8) & 1;
                const f8 = (f >> 7) & 1;
                const n3 =
                    (f11 & (f10 | f9 | f8)) |
                    ((1 - f11) & f10 & f9 & f8);
                return ((block & 7) << 2) | (f11 << 1) | n3;
            }
            const octave = (voice.kc >> 4) & 7;
            const semitone =
                YM2151_CODE_TO_SEMITONE[voice.kc & 0x0f] | 0;
            return ((octave & 7) << 2) | ((semitone >> 1) & 3);
        }

        sustainTarget(op) {
            const sl = op.sl & 0x0f;
            if (this.family === "ym2612") {
                if (sl === 0) return 0;
                if (sl === 15) return 992;
                return sl * 32;
            }
            return sl * 32;
        }

        amUnits(voice) {
            if (this.family === "ym2612") {
                return (
                    this.lfoAmBase * FM_YM2612_AMS_SCALE[voice.ams & 3]
                );
            }
            const ams = voice.ams & 3;
            if (!ams || this.amd === 0) return 0;
            return (
                (this.lfoAmValue / 255) *
                (this.amd / 127) *
                (FM_YM2151_AMS_DB[ams] / 0.09375)
            );
        }

        setChannelKey(ch, mask) {
            const voice = this.channels[ch];
            if (!voice) return;
            const next = mask & 0x0f;
            for (let i = 0; i < 4; i += 1) {
                const on = Boolean(next & (1 << i));
                const was = voice.keyed[i];
                const op = voice.ops[i];
                if (on && !was) {
                    op.keyed = true;
                    op.stage = 1; // attack from the current attenuation
                } else if (!on && was) {
                    op.keyed = false;
                    if (op.stage !== 0) op.stage = 4; // release
                }
                voice.keyed[i] = on;
            }
            voice.keyMask = next;
            if (next !== 0) voice.active = true;
        }

        setVolume(channel, volume) {
            const voice = this.channels[channel];
            if (!voice) return;
            voice.volume = clamp(Number(volume) || 0, 0, 1);
            voice.volumeTl = fmTlForGain(voice.volume);
        }

        // ---- envelope generator ------------------------------------------

        tickEnvelopes() {
            for (let c = 0; c < this.channels.length; c += 1) {
                const voice = this.channels[c];
                if (!voice.active) continue;
                const keyCode = this.keyCodeFor(voice);
                for (let i = 0; i < 4; i += 1) {
                    const op = voice.ops[i];
                    if (op.stage === 0) {
                        op.gain = 0;
                        continue;
                    }
                    let rawR;
                    if (op.stage === 1) rawR = op.ar & 0x1f;
                    else if (op.stage === 2) rawR = op.d1r & 0x1f;
                    else if (op.stage === 3) rawR = op.d2r & 0x1f;
                    else rawR = ((op.rr & 0x0f) << 1) + 1;
                    let k = 0;
                    if (rawR !== 0) {
                        const rate = Math.min(
                            63,
                            (rawR << 1) +
                                (keyCode >> (3 - (op.ks & 3))),
                        );
                        k = egRateIncrement(rate);
                        if (rate >= 63) k = 64;
                    }
                    if (op.stage === 1) {
                        // Exponential approach to full level (0 dB).
                        if (k > 0) {
                            if (k >= 64) op.att = 0;
                            else op.att *= Math.exp(-k / 16);
                            if (op.att <= 0.5) {
                                op.att = 0;
                                op.stage =
                                    this.sustainTarget(op) <= 0 ? 3 : 2;
                            }
                        }
                    } else if (op.stage === 2) {
                        if (k > 0) {
                            const target = this.sustainTarget(op);
                            op.att += k;
                            if (op.att >= target) {
                                op.att = target;
                                op.stage = 3;
                            }
                        }
                    } else if (op.stage === 3) {
                        if (k > 0) {
                            op.att += k;
                            if (op.att > FM_ATT_MAX) op.att = FM_ATT_MAX;
                        }
                    } else if (k > 0) {
                        op.att += k;
                        if (op.att >= FM_ATT_MAX) {
                            op.att = FM_ATT_MAX;
                            op.stage = 0;
                        }
                    }
                    if (op.stage === 0) {
                        op.gain = 0;
                        continue;
                    }
                    let att = op.att + (op.tl & 0x7f) * 8;
                    if (op.amEn) att += this.amUnits(voice);
                    if (voice.isCarrier[i]) att += voice.volumeTl * 8;
                    op.gain =
                        att >= FM_ATT_MAX
                            ? 0
                            : FM_ATT_LUT[att <= 0 ? 0 : Math.round(att)];
                }
            }
        }

        // ---- LFO and timers ----------------------------------------------

        stepLfo(dt) {
            if (this.family === "ym2612") {
                if (this.lfoEnabled) {
                    this.lfoPos +=
                        FM_YM2612_LFO_HZ[this.lfoIdx & 7] * 128 * dt;
                    if (this.lfoPos >= 128) {
                        this.lfoPos -= 128 * Math.floor(this.lfoPos / 128);
                    }
                } else {
                    this.lfoPos = 0;
                }
                const c = Math.floor(this.lfoPos) & 127;
                this.lfoAmBase = c & 64 ? c & 63 : 63 - (c & 63);
                const step = c >> 2;
                const shape = FM_YM2612_PM_SHAPE[step & 15];
                const norm = (step & 16 ? -1 : 1) * shape;
                if (norm !== this.lfoPmNorm) {
                    this.lfoPmNorm = norm;
                    this.lfoStamp += 1;
                }
                return;
            }
            if (this.lfoReset) {
                this.lfoPos = 0;
                this.lfoNoiseStep = -1;
            } else {
                const hz =
                    YM2151_CLOCK * Math.pow(2, this.lfrq / 16 - 32);
                this.lfoPos += hz * 256 * dt;
                if (this.lfoPos >= 256) {
                    this.lfoPos -= 256 * Math.floor(this.lfoPos / 256);
                }
            }
            const p = Math.floor(this.lfoPos) & 255;
            let am = 0;
            let pm = 0;
            switch (this.lfoWave & 3) {
                case 0: // sawtooth
                    am = 255 - p;
                    pm = p < 128 ? p : p - 255;
                    break;
                case 1: // square
                    if (p < 128) {
                        am = 255;
                        pm = 128;
                    } else {
                        am = 0;
                        pm = -128;
                    }
                    break;
                case 2: // triangle
                    am = p < 128 ? 255 - p * 2 : p * 2 - 256;
                    if (p < 64) pm = p * 2;
                    else if (p < 128) pm = (128 - p) * 2;
                    else if (p < 192) pm = -(p - 128) * 2;
                    else pm = -(256 - p) * 2;
                    break;
                default: {
                    // Noise: sample-and-hold values from a 15-bit LFSR.
                    if (p !== this.lfoNoiseStep) {
                        this.lfoNoiseStep = p;
                        const bit =
                            ((this.lfoLfsr >> 0) ^ (this.lfoLfsr >> 1)) &
                            1;
                        this.lfoLfsr =
                            (this.lfoLfsr >> 1) | (bit << 14);
                        this.lfoNoiseAm = this.lfoLfsr & 0xff;
                        this.lfoNoisePm =
                            ((this.lfoLfsr >> 7) & 0xff) - 128;
                    }
                    am = this.lfoNoiseAm;
                    pm = this.lfoNoisePm;
                    break;
                }
            }
            this.lfoAmValue = am;
            const norm = pm / 128;
            if (norm !== this.lfoPmNorm) {
                this.lfoPmNorm = norm;
                this.lfoStamp += 1;
            }
        }

        timerPeriod(timer) {
            if (this.family === "ym2612") {
                return timer === this.timerA
                    ? (1024 - (this.timerA.reload & 0x3ff)) /
                          YM2612_SAMPLE_RATE
                    : ((256 - (this.timerB.reload & 0xff)) * 16) /
                          YM2612_SAMPLE_RATE;
            }
            return timer === this.timerA
                ? (64 * (1024 - (this.timerA.reload & 0x3ff))) /
                      YM2151_CLOCK
                : (1024 * (256 - (this.timerB.reload & 0xff))) /
                      YM2151_CLOCK;
        }

        fireIRQ() {
            if (typeof this.onIRQ === "function") {
                this.onIRQ(this.readStatus() & 3);
            }
        }

        timerOverflow(isA) {
            if (isA) {
                if (this.timerA.enable) {
                    this.timerA.flag = true;
                    this.fireIRQ();
                }
                if (this.family === "ym2612") {
                    if (this.ch3Csm) {
                        // Channel 3 alternates key-on and key-off.
                        if (this.csmCh3On) {
                            this.setChannelKey(2, 0);
                            this.csmCh3On = false;
                        } else {
                            this.setChannelKey(2, 0x0f);
                            this.csmCh3On = true;
                        }
                    }
                } else if (this.csm) {
                    for (let ch = 0; ch < this.channelCount; ch += 1) {
                        this.setChannelKey(ch, 0);
                        this.setChannelKey(ch, 0x0f);
                    }
                }
            } else if (this.timerB.enable) {
                this.timerB.flag = true;
                this.fireIRQ();
            }
        }

        stepTimers(dt) {
            for (const timer of [this.timerA, this.timerB]) {
                if (!timer.running) continue;
                timer.remaining -= dt;
                let guard = 0;
                while (timer.remaining <= 0 && guard < 8) {
                    timer.remaining += this.timerPeriod(timer);
                    this.timerOverflow(timer === this.timerA);
                    guard += 1;
                }
            }
        }

        setTimerLoad(isA, load) {
            const timer = isA ? this.timerA : this.timerB;
            if (load) {
                if (!timer.running) {
                    timer.running = true;
                    timer.remaining = this.timerPeriod(timer);
                }
            } else {
                timer.running = false;
            }
        }

        readStatus() {
            let status = 0;
            if (this.timerA.flag) status |= 0x01;
            if (this.timerB.flag) status |= 0x02;
            return status;
        }

        // ---- register interface: YM2612 ----------------------------------

        writeRegister(address, value, bank = 0) {
            if (this.family !== "ym2612") {
                this.writeOpm(address, value);
                return;
            }
            const addr = address & 0xff;
            const v = value & 0xff;
            const b = bank ? 1 : 0;
            if (addr >= 0x30 && addr <= 0x9f) {
                const group = (addr - 0x30) >> 4;
                const low = addr & 0x0f;
                const local = low & 3;
                if (local === 3) return;
                const ch = local + (b ? 3 : 0);
                const voice = this.channels[ch];
                const op = voice.ops[(low >> 2) & 3];
                if (group === 0) {
                    op.dt1 = (v >> 4) & 7;
                    op.mul = v & 0x0f;
                } else if (group === 1) {
                    op.tl = v & 0x7f;
                } else if (group === 2) {
                    op.ks = (v >> 6) & 3;
                    op.ar = v & 0x1f;
                } else if (group === 3) {
                    op.amEn = Boolean(v & 0x80);
                    op.d1r = v & 0x1f;
                } else if (group === 4) {
                    op.d2r = v & 0x1f;
                } else if (group === 5) {
                    op.sl = (v >> 4) & 0x0f;
                    op.rr = v & 0x0f;
                } else {
                    op.ssg = v & 0x0f; // stored only; SSG-EG is not modeled
                }
                this.refreshVoice(voice);
                return;
            }
            if (addr >= 0x20 && addr <= 0x2f && !b) {
                switch (addr) {
                    case 0x22:
                        this.lfoEnabled = Boolean(v & 0x08);
                        this.lfoIdx = v & 7;
                        if (!this.lfoEnabled) {
                            this.lfoPos = 0;
                            this.lfoPmNorm = 0;
                            this.lfoAmBase = 63;
                            this.lfoStamp += 1;
                        }
                        break;
                    case 0x24:
                        this.timerA.reload =
                            ((this.timerA.reload & 0x3) | (v << 2)) &
                            0x3ff;
                        break;
                    case 0x25:
                        this.timerA.reload =
                            (this.timerA.reload & 0x3fc) | (v & 3);
                        break;
                    case 0x26:
                        this.timerB.reload = v;
                        break;
                    case 0x27: {
                        this.ch3Special = Boolean(v & 0x40);
                        this.ch3Csm = Boolean(v & 0x80);
                        this.timerA.enable = Boolean(v & 0x04);
                        this.timerB.enable = Boolean(v & 0x08);
                        if (v & 0x10) this.timerA.flag = false;
                        if (v & 0x20) this.timerB.flag = false;
                        this.setTimerLoad(true, Boolean(v & 0x01));
                        this.setTimerLoad(false, Boolean(v & 0x02));
                        this.refreshVoice(this.channels[2]);
                        break;
                    }
                    case 0x28: {
                        const raw = v & 7;
                        const chBits = raw & 3;
                        if (chBits === 3) break;
                        const ch = chBits + (raw & 4 ? 3 : 0);
                        this.setChannelKey(ch, fmKeyMask(v >> 4));
                        break;
                    }
                    case 0x2a:
                        this.dacValue = v;
                        break;
                    case 0x2b:
                        this.dacEnabled = Boolean(v & 0x80);
                        break;
                    default:
                        break;
                }
                return;
            }
            if (addr >= 0xa0 && addr <= 0xae && !(b && addr >= 0xa8)) {
                const low = addr & 0x0f;
                if (addr >= 0xa0 && addr <= 0xa2) {
                    const ch = low + (b ? 3 : 0);
                    const voice = this.channels[ch];
                    voice.fnum =
                        ((voice.highLatch & 7) << 8) | v;
                    this.refreshVoice(voice);
                    return;
                }
                if (addr >= 0xa4 && addr <= 0xa6) {
                    const local = low - 4;
                    const ch = local + (b ? 3 : 0);
                    const voice = this.channels[ch];
                    voice.highLatch = v & 0x07;
                    voice.block = (v >> 3) & 7;
                    return;
                }
                if (!b && addr >= 0xa8 && addr <= 0xaa) {
                    const opIndex = addr === 0xa8 ? 1 : addr === 0xa9 ? 0 : 2;
                    const voice = this.channels[2];
                    const op = voice.ops[opIndex];
                    op.extraFnum =
                        ((op.extraHigh & 7) << 8) | v;
                    this.refreshVoice(voice);
                    return;
                }
                if (!b && addr >= 0xac && addr <= 0xae) {
                    const opIndex = addr === 0xac ? 1 : addr === 0xad ? 0 : 2;
                    const op = this.channels[2].ops[opIndex];
                    op.extraHigh = v & 7;
                    op.extraBlock = (v >> 3) & 7;
                    return;
                }
            }
            if ((addr & 0xfc) === 0xb0) {
                const local = addr & 3;
                if (local === 3) return;
                const voice = this.channels[local + (b ? 3 : 0)];
                voice.feedback = (v >> 3) & 7;
                this.setAlgorithm(voice, v & 7);
                return;
            }
            if ((addr & 0xfc) === 0xb4) {
                const local = addr & 3;
                if (local === 3) return;
                const voice = this.channels[local + (b ? 3 : 0)];
                voice.panL = Boolean(v & 0x80);
                voice.panR = Boolean(v & 0x40);
                voice.ams = (v >> 4) & 3;
                voice.pms = v & 7;
                this.lfoStamp += 1;
            }
        }

        // ---- register interface: YM2151 ----------------------------------

        writeOpm(address, value) {
            const addr = address & 0xff;
            const v = value & 0xff;
            if (addr >= 0x40) {
                const group = (addr - 0x40) >> 5;
                const rel = (addr - 0x40) & 0x1f;
                const ch = rel & 7;
                const voice = this.channels[ch];
                const op = voice.ops[(rel >> 3) & 3];
                if (group === 0) {
                    op.dt1 = (v >> 4) & 7;
                    op.mul = v & 0x0f;
                } else if (group === 1) {
                    op.tl = v & 0x7f;
                } else if (group === 2) {
                    op.ks = (v >> 6) & 3;
                    op.ar = v & 0x1f;
                } else if (group === 3) {
                    op.amEn = Boolean(v & 0x80);
                    op.d1r = v & 0x1f;
                } else if (group === 4) {
                    op.dt2 = (v >> 6) & 3;
                    op.d2r = v & 0x1f;
                } else {
                    op.sl = (v >> 4) & 0x0f;
                    op.rr = v & 0x0f;
                }
                this.refreshVoice(voice);
                return;
            }
            if (addr >= 0x20 && addr <= 0x27) {
                const voice = this.channels[addr & 7];
                voice.panR = Boolean(v & 0x80);
                voice.panL = Boolean(v & 0x40);
                voice.feedback = (v >> 3) & 7;
                this.setAlgorithm(voice, v & 7);
                return;
            }
            if (addr >= 0x28 && addr <= 0x2f) {
                const voice = this.channels[addr & 7];
                voice.kc = v & 0x7f;
                this.refreshVoice(voice);
                return;
            }
            if (addr >= 0x30 && addr <= 0x37) {
                const voice = this.channels[addr & 7];
                voice.kf = (v >> 2) & 0x3f;
                this.refreshVoice(voice);
                return;
            }
            if (addr >= 0x38 && addr <= 0x3f) {
                const voice = this.channels[addr & 7];
                voice.pms = (v >> 4) & 7;
                voice.ams = v & 3;
                this.lfoStamp += 1;
                return;
            }
            switch (addr) {
                case 0x01:
                    this.lfoReset = Boolean(v & 0x02);
                    if (this.lfoReset) {
                        this.lfoPos = 0;
                        this.lfoNoiseStep = -1;
                    }
                    break;
                case 0x08:
                    this.setChannelKey(v & 7, fmKeyMask(v >> 3));
                    break;
                case 0x0f:
                    this.noiseEnable = Boolean(v & 0x80);
                    this.noiseFreq = v & 0x1f;
                    break;
                case 0x10:
                    this.timerA.reload =
                        ((this.timerA.reload & 0x3) | (v << 2)) &
                        0x3ff;
                    break;
                case 0x11:
                    this.timerA.reload =
                        (this.timerA.reload & 0x3fc) | (v & 3);
                    break;
                case 0x12:
                    this.timerB.reload = v;
                    break;
                case 0x14:
                    this.timerA.enable = Boolean(v & 0x04);
                    this.timerB.enable = Boolean(v & 0x08);
                    if (v & 0x10) this.timerA.flag = false;
                    if (v & 0x20) this.timerB.flag = false;
                    this.csm = Boolean(v & 0x80);
                    this.setTimerLoad(true, Boolean(v & 0x01));
                    this.setTimerLoad(false, Boolean(v & 0x02));
                    break;
                case 0x18:
                    this.lfrq = v;
                    break;
                case 0x19:
                    if (v & 0x80) this.pmd = v & 0x7f;
                    else this.amd = v & 0x7f;
                    this.lfoStamp += 1;
                    break;
                case 0x1b:
                    this.lfoWave = v & 3;
                    this.ct = v >> 6;
                    break;
                default:
                    break;
            }
        }

        // ---- patch and studio helpers ------------------------------------

        applyYm2612Patch(channel, regs, info) {
            const voice = this.channels[channel];
            if (!voice) return;
            const bank = channel < 3 ? 0 : 1;
            const local = channel < 3 ? channel : channel - 3;
            const rawCh = channel < 3 ? channel : channel + 1;
            const w = (address, value) =>
                this.writeRegister(address, value & 0xff, bank);
            // Release first so a reused slot retriggers cleanly.
            this.writeRegister(0x28, rawCh, 0);
            w(0xb0 + local, ((regs.fb & 7) << 3) | (regs.alg & 7));
            w(
                0xb4 + local,
                0xc0 | ((regs.ams & 3) << 4) | (regs.pms & 7),
            );
            for (let op = 0; op < 4; op += 1) {
                const o = regs.ops[op];
                const base = op * 4 + local;
                w(0x30 + base, ((o.dt1 & 7) << 4) | (o.mul & 0x0f));
                w(0x40 + base, o.tl & 0x7f);
                w(0x50 + base, ((o.ks & 3) << 6) | (o.ar & 0x1f));
                w(0x60 + base, (o.amEn ? 0x80 : 0) | (o.d1r & 0x1f));
                w(0x70 + base, o.d2r & 0x1f);
                w(
                    0x80 + base,
                    ((o.sl & 0x0f) << 4) | (o.rr & 0x0f),
                );
                w(0x90 + base, 0);
            }
            if (regs.lfoOn) {
                this.writeRegister(0x22, regs.lfoValue & 0xff, 0);
            }
            const f = fmFreqToYm2612(info.freq);
            w(0xa4 + local, f.high);
            w(0xa0 + local, f.low);
            this.setVolume(channel, info.volume);
            voice.softPanL = 1;
            voice.softPanR = 1;
            this.writeRegister(0x28, 0xf0 | rawCh, 0);
        }

        applyYm2612Pitch(channel, freq) {
            const bank = channel < 3 ? 0 : 1;
            const local = channel < 3 ? channel : channel - 3;
            const f = fmFreqToYm2612(freq);
            this.writeRegister(0xa4 + local, f.high, bank);
            this.writeRegister(0xa0 + local, f.low, bank);
        }

        applyYm2151Patch(channel, regs, info) {
            const voice = this.channels[channel];
            if (!voice) return;
            const w = (addr, val) => this.writeOpm(addr, val & 0xff);
            w(0x08, channel);
            const pan = clamp(Number(info.pan) || 0, -1, 1);
            let panBits = 0xc0;
            if (pan >= 0.5) panBits = 0x80;
            else if (pan <= -0.5) panBits = 0x40;
            w(
                0x20 + channel,
                panBits | ((regs.fb & 7) << 3) | (regs.alg & 7),
            );
            w(
                0x38 + channel,
                ((regs.pms & 7) << 4) | (regs.ams & 3),
            );
            for (let op = 0; op < 4; op += 1) {
                const o = regs.ops[op];
                const base = 0x40 + op * 8 + channel;
                w(base, ((o.dt1 & 7) << 4) | (o.mul & 0x0f));
                w(base + 0x20, o.tl & 0x7f);
                w(base + 0x40, ((o.ks & 3) << 6) | (o.ar & 0x1f));
                w(
                    base + 0x60,
                    (o.amEn ? 0x80 : 0) | (o.d1r & 0x1f),
                );
                w(
                    base + 0x80,
                    ((o.dt2 & 3) << 6) | (o.d2r & 0x1f),
                );
                w(
                    base + 0xa0,
                    ((o.sl & 0x0f) << 4) | (o.rr & 0x0f),
                );
            }
            if (regs.lfoOn) {
                w(0x01, 0x00);
                w(0x18, regs.lfrq & 0xff);
                w(0x19, regs.amd & 0x7f);
                w(0x19, 0x80 | (regs.pmd & 0x7f));
                w(0x1b, regs.wave & 3);
            }
            const f = fmFreqToYm2151(info.freq);
            w(0x28 + channel, f.kc);
            w(0x30 + channel, f.kfReg);
            this.setVolume(channel, info.volume);
            voice.softPanL = pan <= 0 ? 1 : 1 - pan;
            voice.softPanR = pan >= 0 ? 1 : 1 + pan;
            w(0x08, 0x78 | channel);
        }

        applyYm2151Pitch(channel, freq) {
            const f = fmFreqToYm2151(freq);
            this.writeOpm(0x28 + channel, f.kc);
            this.writeOpm(0x30 + channel, f.kfReg);
        }

        // ---- render -------------------------------------------------------

        render(frames) {
            const out = new Float32Array(frames * 2);
            const voices = this.channels;
            let anyActive = false;
            for (let c = 0; c < voices.length; c += 1) {
                if (voices[c].active) {
                    anyActive = true;
                    break;
                }
            }
            const timersRunning =
                this.timerA.running || this.timerB.running;
            if (!anyActive && !timersRunning) return out;
            const internalRate = OUTPUT_RATE * 2;
            const dt = 1 / internalRate;
            const frameDt = 1 / OUTPUT_RATE;
            const steps = 1 << (this.dacBits - 1);
            for (let frame = 0; frame < frames; frame += 1) {
                this.stepLfo(frameDt);
                let left = 0;
                let right = 0;
                for (let sub = 0; sub < 2; sub += 1) {
                    this.stepTimers(dt);
                    this.egCarry += this.egRate * dt;
                    if (this.egCarry >= 1) {
                        const ticks = Math.min(4, Math.floor(this.egCarry));
                        this.egCarry -= ticks;
                        for (let t = 0; t < ticks; t += 1) {
                            this.tickEnvelopes();
                        }
                    }
                    for (let c = 0; c < voices.length; c += 1) {
                        const voice = voices[c];
                        if (!voice.active) continue;
                        if (voice._pmStamp !== this.lfoStamp) {
                            this.updatePitchMod(voice);
                            voice._pmStamp = this.lfoStamp;
                        }
                        const pm = voice.pitchMod;
                        let alive = false;
                        let carrierSum = 0;
                        for (let opIndex = 0; opIndex < 4; opIndex += 1) {
                            const op = voice.ops[opIndex];
                            if (op.stage === 0) {
                                op.out = 0;
                                continue;
                            }
                            alive = true;
                            const inc =
                                (op.baseFreq * op.ratio * pm * TAU) /
                                internalRate;
                            let phase = op.phase + inc;
                            if (phase >= TAU) {
                                phase -= TAU * Math.floor(phase / TAU);
                            }
                            op.phase = phase;
                            const incoming = voice.incoming[opIndex];
                            let modulation = 0;
                            for (let m = 0; m < incoming.length; m += 1) {
                                modulation += voice.ops[incoming[m]].out;
                            }
                            let feedback = 0;
                            if (opIndex === 0 && voice.feedback > 0) {
                                feedback =
                                    (voice.fbHistory[0] +
                                        voice.fbHistory[1]) *
                                    0.5;
                            }
                            const raw = Math.sin(
                                phase + modulation * 2.9 + feedback * 3.2,
                            );
                            if (opIndex === 0) {
                                voice.fbHistory[1] = voice.fbHistory[0];
                                voice.fbHistory[0] =
                                    raw *
                                    op.gain *
                                    (voice.feedback / 7);
                            }
                            op.out = raw * op.gain;
                        }
                        if (!alive) {
                            voice.active = false;
                            continue;
                        }
                        for (let k = 0; k < voice.carriers.length; k += 1) {
                            carrierSum += voice.ops[voice.carriers[k]].out;
                        }
                        carrierSum /= voice.carrierCount;
                        const value = carrierSum * 0.42;
                        const lGain = voice.panL ? voice.softPanL : 0;
                        const rGain = voice.panR ? voice.softPanR : 0;
                        left += value * lGain;
                        right += value * rGain;
                    }
                }
                let l = left / 2;
                let r = right / 2;
                l = clamp(l, -1.4, 1.4);
                l = Math.round(l * steps) / steps;
                if (this.stereo) {
                    r = clamp(r, -1.4, 1.4);
                    r = Math.round(r * steps) / steps;
                } else {
                    r = l;
                }
                out[frame * 2] = l * 0.5;
                out[frame * 2 + 1] = r * 0.5;
            }
            return out;
        }
    }

    class Ym2612Core {
        constructor() {
            this.fm = new FmEngine(6, {
                family: "ym2612",
                stereo: false,
                dacBits: 9,
            });
            this.psg = new Sn76489();
            this.reset();
        }

        reset() {
            this.fm.reset();
            this.psg.reset();
        }

        // Four write ports like the Z80 view of the chip:
        // 0 = address (part I), 1 = data, 2 = address (part II), 3 = data.
        write(port, value) {
            const v = value & 0xff;
            switch (port & 3) {
                case 0:
                    this.fm.addressLatch = v;
                    this.fm.dataBank = 0;
                    break;
                case 2:
                    this.fm.addressLatch = v;
                    this.fm.dataBank = 1;
                    break;
                default:
                    this.fm.writeRegister(
                        this.fm.addressLatch,
                        v,
                        this.fm.dataBank,
                    );
                    break;
            }
        }

        writeRegister(address, value, part = 0) {
            this.fm.writeRegister(address & 0xff, value & 0xff, part ? 1 : 0);
        }

        read(port = 0) {
            return this.fm.readStatus();
        }

        setIRQHandler(handler) {
            this.fm.onIRQ = typeof handler === "function" ? handler : null;
        }

        program(channel, info) {
            if (channel < 6) {
                const regs = fmPatchRegisters(
                    fmPatchFor(info.kind, info.category),
                    "ym2612",
                    YM2612_EG_RATE,
                );
                this.fm.applyYm2612Patch(channel, regs, info);
                return;
            }
            // Channels 6-9 are the paired SN76489 PSG: 3 tones + noise.
            this.psg.program(channel - 6, info);
        }

        setVolume(channel, volume) {
            if (channel < 6) this.fm.setVolume(channel, volume);
            else this.psg.setVolume(channel - 6, volume);
        }

        setPitch(channel, freq) {
            if (channel < 6) this.fm.applyYm2612Pitch(channel, freq);
            else this.psg.setPitch(channel - 6, freq);
        }

        noteOff(channel) {
            if (channel < 6) {
                this.writeRegister(
                    0x28,
                    channel < 3 ? channel : channel + 1,
                    0,
                );
            } else {
                this.psg.noteOff(channel - 6);
            }
        }

        render(frames) {
            const fmOut = this.fm.render(frames);
            const psgOut = this.psg.render(frames);
            for (let i = 0; i < fmOut.length; i += 1) {
                fmOut[i] = clamp(fmOut[i] + psgOut[i], -1.2, 1.2);
            }
            return fmOut;
        }
    }

    class Ym2151Core {
        constructor() {
            this.fm = new FmEngine(8, {
                family: "ym2151",
                stereo: true,
                dacBits: 10,
            });
            this.reset();
        }

        reset() {
            this.fm.reset();
        }

        write(address, value) {
            this.fm.writeOpm(address & 0xff, value & 0xff);
        }

        writeRegister(address, value) {
            this.fm.writeOpm(address & 0xff, value & 0xff);
        }

        read(port = 0) {
            return this.fm.readStatus();
        }

        readStatus() {
            return this.fm.readStatus();
        }

        setIRQHandler(handler) {
            this.fm.onIRQ = typeof handler === "function" ? handler : null;
        }

        program(channel, info) {
            const regs = fmPatchRegisters(
                fmPatchFor(info.kind, info.category),
                "ym2151",
                YM2151_EG_RATE,
            );
            this.fm.applyYm2151Patch(channel, regs, info);
        }

        setVolume(channel, volume) {
            this.fm.setVolume(channel, volume);
        }

        setPitch(channel, freq) {
            this.fm.applyYm2151Pitch(channel, freq);
        }

        noteOff(channel) {
            this.write(0x08, channel & 7);
        }

        render(frames) {
            return this.fm.render(frames);
        }
    }

    // ------------------------------------------------------------------------
    // Browser pool
    // ------------------------------------------------------------------------

    const CHIP_SPECS = {
        sms_sn76489: {
            coreType: "sn76489",
            create: () => new Sn76489(),
            chipCount: 4,
            slots: 4,
            readyStatus: "SN76489 · READY · 4 × 4 CH",
            resetStatus: "SN76489 · RESET",
            fallbackStatus: "SN76489 · FALLBACK",
            noiseSlots: [3],
            toneSlots: [0, 1, 2],
            hardwareEnvelope: false,
        },
        ay38910: {
            coreType: "ay38910",
            create: () => new Ay38910(),
            chipCount: 4,
            slots: 4,
            readyStatus: "AY-3-8910 · READY · 4 × 4 CH",
            resetStatus: "AY-3-8910 · RESET",
            fallbackStatus: "AY-3-8910 · FALLBACK",
            noiseSlots: [3],
            toneSlots: [0, 1, 2],
            hardwareEnvelope: false,
        },
        atari_pokey: {
            coreType: "pokey",
            create: () => new Pokey(),
            chipCount: 4,
            slots: 4,
            readyStatus: "POKEY · READY · 4 × 4 CH",
            resetStatus: "POKEY · RESET",
            fallbackStatus: "POKEY · FALLBACK",
            noiseSlots: [0, 1, 2, 3],
            toneSlots: [0, 1, 2, 3],
            hardwareEnvelope: false,
        },
        pc_engine_huc6280: {
            coreType: "huc6280",
            create: () => new Huc6280(),
            chipCount: 4,
            slots: 6,
            readyStatus: "HuC6280 · READY · 4 × 6 CH",
            resetStatus: "HuC6280 · RESET",
            fallbackStatus: "HuC6280 · FALLBACK",
            noiseSlots: [4, 5],
            toneSlots: [0, 1, 2, 3],
            hardwareEnvelope: false,
        },
        commodore_sid: {
            coreType: "sid6581",
            create: () => new Sid6581(),
            chipCount: 4,
            slots: 3,
            readyStatus: "SID 6581 · READY · 4 × 3 CH",
            resetStatus: "SID 6581 · RESET",
            fallbackStatus: "SID 6581 · FALLBACK",
            noiseSlots: [0, 1, 2],
            toneSlots: [0, 1, 2],
            hardwareEnvelope: true,
        },
        genesis_ym2612: {
            coreType: "ym2612",
            create: () => new Ym2612Core(),
            chipCount: 3,
            slots: 10,
            readyStatus: "YM2612 · READY · 3 × 10 CH",
            resetStatus: "YM2612 · RESET",
            fallbackStatus: "YM2612 · FALLBACK",
            noiseSlots: [9],
            kickSlots: [0, 1, 2, 3, 4, 5],
            toneSlots: [0, 1, 2, 3, 4, 5, 6, 7, 8],
            hardwareEnvelope: true,
        },
        arcade_ym2151: {
            coreType: "ym2151",
            create: () => new Ym2151Core(),
            chipCount: 2,
            slots: 8,
            readyStatus: "YM2151 · READY · 2 × 8 CH",
            resetStatus: "YM2151 · RESET",
            fallbackStatus: "YM2151 · FALLBACK",
            noiseSlots: [0, 1, 2, 3, 4, 5, 6, 7],
            toneSlots: [0, 1, 2, 3, 4, 5, 6, 7],
            hardwareEnvelope: true,
        },
    };

    function resampleStereo(source, outputFrames) {
        const sourceFrames = Math.max(1, source.length / 2);
        const output = new Float32Array(outputFrames * 2);
        for (let frame = 0; frame < outputFrames; frame += 1) {
            const position =
                (frame * (sourceFrames - 1)) /
                Math.max(1, outputFrames - 1);
            const lower = Math.floor(position);
            const upper = Math.min(sourceFrames - 1, lower + 1);
            const blend = position - lower;
            output[frame * 2] =
                source[lower * 2] * (1 - blend) + source[upper * 2] * blend;
            output[frame * 2 + 1] =
                source[lower * 2 + 1] * (1 - blend) +
                source[upper * 2 + 1] * blend;
        }
        return output;
    }

    class RetroPool {
        constructor(systemId, ctx, destination, callbacks = {}) {
            const spec = CHIP_SPECS[systemId];
            if (!spec) {
                throw new Error(`No retro chip pool exists for "${systemId}".`);
            }
            this.systemId = systemId;
            this.spec = spec;
            this.ctx = ctx;
            this.destination = destination;
            this.onStatus = callbacks.onStatus || (() => {});
            this.onVoice = callbacks.onVoice || (() => {});
            this.chipCount = spec.chipCount;
            this.cores = [];
            this.voices = [];
            this.outputRate = OUTPUT_RATE;
            this.worklet = null;
            this.ready = false;
            this.loading = false;
            this.disabled = false;
            this.disposed = false;
            this.events = [];
            this.waitingTriggers = [];
            this.renderCursor = 0;
            this.renderTimer = null;
            this.master = 0.85;
            this.initialize();
        }

        async initialize() {
            try {
                if (!window.AudioWorkletNode || !this.ctx.audioWorklet) {
                    throw new Error(
                        "AudioWorklet is not available in this browser.",
                    );
                }
                if (!this.ctx.__ludusPcmWorkletPromise) {
                    this.ctx.__ludusPcmWorkletPromise =
                        this.ctx.audioWorklet.addModule(
                            new URL(
                                "spc-audio-worklet.js",
                                document.baseURI,
                            ).href,
                        );
                }
                await this.ctx.__ludusPcmWorkletPromise;
                if (this.disposed) return;
                this.worklet = new AudioWorkletNode(
                    this.ctx,
                    "spc-pcm-output",
                    {
                        numberOfInputs: 0,
                        numberOfOutputs: 1,
                        outputChannelCount: [2],
                    },
                );
                this.worklet.connect(this.destination);
                this.cores = Array.from({ length: this.chipCount }, () =>
                    this.spec.create(),
                );
                this.resetCores();
                for (const core of this.cores) {
                    if (typeof core.setMaster === "function") {
                        core.setMaster(this.master);
                    }
                }
                this.ready = true;
                this.loading = false;
                this.renderCursor = this.ctx.currentTime + 0.05;
                this.renderTimer = window.setInterval(
                    () => this.renderAhead(),
                    20,
                );
                this.onStatus(this.spec.readyStatus, true);
                const queued = this.waitingTriggers.splice(0);
                queued.forEach((event) => this.queueTrigger(event));
                this.renderAhead();
            } catch (error) {
                if (this.disposed) return;
                this.loading = false;
                this.disabled = true;
                console.warn(
                    `Retro chip (${this.systemId}) initialization failed:`,
                    error,
                );
                this.onStatus(this.spec.fallbackStatus, false);
            }
        }

        resetCores() {
            for (const core of this.cores) core.reset();
            this.voices = Array.from({ length: this.chipCount }, () =>
                new Array(this.spec.slots).fill(null),
            );
        }

        updateSettings(master) {
            if (Number.isFinite(Number(master))) {
                this.master = clamp(Number(master), 0, 1);
            }
            for (const core of this.cores) {
                if (typeof core.setMaster === "function") {
                    core.setMaster(this.master);
                }
            }
        }

        reset() {
            if (!this.ready) return;
            this.worklet?.port.postMessage({ type: "clear" });
            this.events = [];
            this.resetCores();
            this.renderCursor = this.ctx.currentTime + 0.05;
            this.onStatus(this.spec.resetStatus, true);
        }

        queueTrigger(event) {
            if (this.disabled) return false;
            if (!this.ready) {
                this.waitingTriggers.push(event);
                return true;
            }
            const soonest = Math.max(
                this.ctx.currentTime + 0.012,
                this.renderCursor + 0.001,
            );
            const start = Math.max(
                soonest,
                Number.isFinite(event.time) ? event.time : soonest,
            );
            const params = event.params || {};
            const recipe = recipeFor(event.soundId);
            const kind = recipe ? recipe.kind : "lead";
            const channel = channelKindFor(event.soundId, event.trackId);
            const sustained = SUSTAINED_KINDS.includes(kind);
            const requested = Number(params.durationSeconds);
            const baseDuration =
                requested > 0
                    ? requested
                    : sustained
                      ? 0.22
                      : recipe?.duration || 0.22;
            const duration = Math.max(0.045, baseDuration);
            const volume = clamp(
                Number(event.volume ?? 0.7) *
                    Math.max(0, 1 + Number(params.volume || 0)),
                0,
                1,
            );
            const pitch = Number(event.pitch) > 0 ? Number(event.pitch) : 1;
            const baseTone =
                Number(recipe?.tone) ||
                (channel === "noise"
                    ? 1800
                    : channel === "kick"
                      ? 57
                      : channel === "triangle"
                        ? 110
                        : 440);
            const baseFreq =
                baseTone *
                pitch *
                (channel === "kick" ? 1.9 : 1);
            const note = {
                event,
                recipe,
                kind,
                channel,
                at: start,
                endAt: start + duration,
                duration,
                baseFreq: baseTone * pitch,
                volume,
                chip: -1,
                slot: -1,
                info: {
                    kind,
                    category: channel,
                    freq: channel === "noise" ? baseTone * pitch : baseFreq,
                    baseFreq: baseTone * pitch,
                    volume,
                    pan: clamp(Number(event.pan) || 0, -1, 1),
                    pitch,
                },
            };
            this.events.push(
                { type: "note-on", at: start, note },
                { type: "note-off", at: start + duration, note },
            );
            if (channel === "kick") {
                this.events.push(
                    {
                        type: "pitch",
                        at: start + duration * 0.16,
                        note,
                        freq: note.baseFreq * 1.08,
                    },
                    {
                        type: "pitch",
                        at: start + duration * 0.38,
                        note,
                        freq: note.baseFreq * 0.82,
                    },
                );
            }
            if (!this.spec.hardwareEnvelope) {
                const mid = Math.max(0.02, volume * 0.62);
                const low = Math.max(0.012, volume * 0.32);
                this.events.push(
                    {
                        type: "volume",
                        at: start + duration * 0.55,
                        note,
                        volume: mid,
                    },
                    {
                        type: "volume",
                        at: start + duration * 0.82,
                        note,
                        volume: low,
                    },
                );
            }
            this.events.sort((a, b) => a.at - b.at);
            this.renderAhead();
            return true;
        }

        renderAhead() {
            if (!this.ready || !this.worklet) return;
            const now = this.ctx.currentTime;
            if (this.renderCursor < now + 0.015) {
                this.worklet.port.postMessage({ type: "clear" });
                this.renderCursor = now + 0.04;
            }
            const horizon = now + 0.09;
            while (this.renderCursor < horizon - 0.0005) {
                const next = this.events[0];
                if (next && next.at <= this.renderCursor + 0.0005) {
                    this.events.shift();
                    this.applyEvent(next);
                    continue;
                }
                const target = next ? Math.min(next.at, horizon) : horizon;
                this.renderSegment(Math.max(0.001, target - this.renderCursor));
            }
        }

        renderSegment(seconds) {
            const rate = this.outputRate || OUTPUT_RATE;
            const frames = Math.max(1, Math.round(seconds * rate));
            const actualSeconds = frames / rate;
            const mixed = new Float32Array(frames * 2);
            for (const core of this.cores) {
                const pcm = core.render(frames);
                for (let index = 0; index < mixed.length; index += 1) {
                    mixed[index] += pcm[index];
                }
            }
            if (this.master !== 1) {
                for (let index = 0; index < mixed.length; index += 1) {
                    mixed[index] *= this.master;
                }
            }
            const outputFrames = Math.max(
                1,
                Math.round(actualSeconds * this.ctx.sampleRate),
            );
            const output = resampleStereo(mixed, outputFrames);
            this.worklet?.port.postMessage(
                { type: "enqueue", frames: output },
                [output.buffer],
            );
            this.renderCursor += actualSeconds;
        }

        candidateSlots(note) {
            if (note.channel === "noise") return this.spec.noiseSlots;
            if (note.channel === "kick" && this.spec.kickSlots) {
                return this.spec.kickSlots;
            }
            return this.spec.toneSlots;
        }

        allocateChannel(note) {
            const slots = this.candidateSlots(note);
            let candidate = null;
            for (let chip = 0; chip < this.chipCount; chip += 1) {
                for (const slot of slots) {
                    const voice = this.voices[chip][slot];
                    if (!voice || voice.endAt <= note.at) {
                        return { chip, slot };
                    }
                    if (
                        !candidate ||
                        voice.endAt < candidate.voice.endAt
                    ) {
                        candidate = { chip, slot, voice };
                    }
                }
            }
            return { chip: candidate.chip, slot: candidate.slot };
        }

        applyEvent(entry) {
            const note = entry.note;
            if (entry.type === "note-on") {
                const target = this.allocateChannel(note);
                note.chip = target.chip;
                note.slot = target.slot;
                this.cores[target.chip].program(target.slot, note.info);
                this.voices[target.chip][target.slot] = note;
                this.onVoice(note.event.trackId);
                return;
            }
            if (note.chip < 0) return;
            const current = this.voices[note.chip][note.slot];
            if (entry.type === "note-off") {
                if (current !== note) return;
                this.cores[note.chip].noteOff(note.slot);
                this.voices[note.chip][note.slot] = null;
                return;
            }
            if (current !== note) return;
            if (entry.type === "volume") {
                this.cores[note.chip].setVolume(note.slot, entry.volume);
            } else if (entry.type === "pitch") {
                this.cores[note.chip].setPitch(note.slot, entry.freq);
            }
        }

        dispose() {
            this.disposed = true;
            if (this.renderTimer) window.clearInterval(this.renderTimer);
            this.renderTimer = null;
            this.worklet?.disconnect();
            this.worklet = null;
            this.ready = false;
            this.events = [];
            this.waitingTriggers = [];
            this.cores = [];
            this.voices = [];
        }
    }

    return {
        OUTPUT_RATE,
        CHIP_SPECS,
        SUPPORTED: Object.keys(CHIP_SPECS),
        Sn76489,
        Ay38910,
        Pokey,
        Huc6280,
        Sid6581,
        Ym2612Core,
        Ym2151Core,
        RetroPool,
        supports: (systemId) => Boolean(CHIP_SPECS[systemId]),
        channelKindFor,
    };
});
