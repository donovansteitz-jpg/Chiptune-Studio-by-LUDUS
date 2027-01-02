/*
 * Game Boy DMG APU emulation for Chiptune Studio.
 *
 * This is an original, register-level model of the monochrome Game Boy
 * (DMG-CPU) audio hardware. It models the four hardware channels (pulse 1
 * with sweep, pulse 2, wave, noise), the shared frame sequencer, the four
 * 4-bit DACs, NR50/NR51 mixing and the output high-pass filter. The chip runs
 * at the real APU clock (4.194304 MHz / 4 = 1,048,576 Hz) and is box-filtered
 * to 32,768 Hz stereo output, matching the studio's 32 kHz S-DSP pipeline.
 *
 * Register-level behavior follows the hardware documentation in the GBdev
 * Pan Docs. The emulator writes real NRxx registers, wave RAM and trigger
 * bits; it does not shape audio with oscillators or bit-crusher effects.
 */
(function (root, factory) {
    if (typeof module === "object" && module.exports) {
        module.exports = factory();
    } else {
        root.GameBoyApu = factory();
    }
})(typeof self !== "undefined" ? self : this, function () {
    "use strict";

    const CPU_CLOCK = 4194304;
    const APU_CLOCK = CPU_CLOCK / 4; // 1,048,576 Hz
    const OUTPUT_RATE = 32768; // APU_CLOCK / 32
    const APU_TICKS_PER_SAMPLE = APU_CLOCK / OUTPUT_RATE; // 32
    const FRAME_SEQUENCER_TICKS = APU_CLOCK / 512; // 2048 ticks = 512 Hz all modes
    const DUTY_PATTERNS = [0x01, 0x81, 0x87, 0x7e]; // 12.5%, 25%, 50%, 75% (MSB first)
    const HPF_CHARGE = Math.pow(0.999958, CPU_CLOCK / OUTPUT_RATE);

    // Bits that always read as 1 on the DMG (unused / write-only registers).
    const READ_MASKS = new Uint8Array(0x30);
    READ_MASKS[0x10] = 0x80;
    READ_MASKS[0x11] = 0x3f;
    READ_MASKS[0x12] = 0x00;
    READ_MASKS[0x13] = 0xff;
    READ_MASKS[0x14] = 0xbf;
    READ_MASKS[0x15] = 0xff;
    READ_MASKS[0x16] = 0x3f;
    READ_MASKS[0x17] = 0x00;
    READ_MASKS[0x18] = 0xff;
    READ_MASKS[0x19] = 0xbf;
    READ_MASKS[0x1a] = 0x7f;
    READ_MASKS[0x1b] = 0xff;
    READ_MASKS[0x1c] = 0x9f;
    READ_MASKS[0x1d] = 0xff;
    READ_MASKS[0x1e] = 0xbf;
    READ_MASKS[0x1f] = 0xff;
    READ_MASKS[0x20] = 0xff;
    READ_MASKS[0x21] = 0x00;
    READ_MASKS[0x22] = 0x00;
    READ_MASKS[0x23] = 0xbf;
    READ_MASKS[0x24] = 0x00;
    READ_MASKS[0x25] = 0x00;

    function clamp(value, min, max) {
        return value < min ? min : value > max ? max : value;
    }

    function createPulseChannel(base) {
        return {
            type: "pulse",
            base,
            enabled: false,
            lengthCounter: 0,
            lengthEnable: false,
            freqValue: 0,
            timer: 0,
            dutyPos: 0,
            dutyStarted: false,
            volume: 0,
            envDir: 0,
            envPace: 0,
            envTimer: 0,
            sweepShadow: 0,
            sweepTimer: 0,
            sweepEnabled: false,
            sweepNegateUsed: false,
        };
    }

    function createWaveChannel() {
        return {
            type: "wave",
            base: 0x1a,
            enabled: false,
            lengthCounter: 0,
            lengthEnable: false,
            freqValue: 0,
            timer: 0,
            wavePos: 0,
            sample: 0,
        };
    }

    function createNoiseChannel() {
        return {
            type: "noise",
            base: 0x20,
            enabled: false,
            lengthCounter: 0,
            lengthEnable: false,
            timer: 0,
            lfsr: 0x7fff,
            volume: 0,
            envDir: 0,
            envPace: 0,
            envTimer: 0,
        };
    }

    class GbApu {
        constructor() {
            this.regs = new Uint8Array(0x30); // indexed by low byte 0x10..0x26
            this.waveRam = new Uint8Array(16);
            this.channels = [
                createPulseChannel(0x10),
                createPulseChannel(0x15),
                createWaveChannel(),
                createNoiseChannel(),
            ];
            this.reset();
        }

        reset() {
            this.regs.fill(0);
            this.waveRam.fill(0);
            this.powered = false;
            this.frameStep = 0;
            this.frameTimer = FRAME_SEQUENCER_TICKS;
            this.capacitorLeft = 0;
            this.capacitorRight = 0;
            this.channels = [
                createPulseChannel(0x10),
                createPulseChannel(0x15),
                createWaveChannel(),
                createNoiseChannel(),
            ];
        }

        // --- Public chip bus -------------------------------------------------

        isActive() {
            return this.powered && this._anyChannelEnabled();
        }

        write(address, value) {
            const low = address & 0xff;
            value &= 0xff;

            if (low >= 0x30 && low <= 0x3f) {
                // DMG locks wave RAM while CH3 is active; reads return $FF and
                // writes are ignored. The studio disables the channel first.
                if (this.powered && this.channels[2].enabled) return;
                this.waveRam[low - 0x30] = value;
                return;
            }

            if (low === 0x26) {
                const on = (value & 0x80) !== 0;
                if (on && !this.powered) this._powerOn();
                else if (!on && this.powered) this._powerOff();
                return;
            }

            if (low < 0x10 || low > 0x25) return;

            if (!this.powered) {
                // On monochrome models the length timers stay writable while
                // the APU is powered off. Every other register is read-only.
                if (low === 0x11 || low === 0x16) {
                    this.regs[low] = value;
                    this.channels[low === 0x11 ? 0 : 1].lengthCounter =
                        64 - (value & 0x3f);
                } else if (low === 0x1b) {
                    this.regs[low] = value;
                    this.channels[2].lengthCounter = 256 - value;
                } else if (low === 0x20) {
                    this.regs[low] = value;
                    this.channels[3].lengthCounter = 64 - (value & 0x3f);
                }
                return;
            }

            this.regs[low] = value;

            switch (low) {
                case 0x10: {
                    // DMG sweep quirk: clearing the direction bit after a
                    // subtraction sweep has been calculated disables CH1.
                    const ch1 = this.channels[0];
                    if (ch1.sweepNegateUsed && (value & 0x08) === 0) {
                        ch1.enabled = false;
                    }
                    break;
                }
                case 0x11:
                    this.channels[0].lengthCounter = 64 - (value & 0x3f);
                    break;
                case 0x12:
                    if ((value & 0xf8) === 0) this.channels[0].enabled = false;
                    break;
                case 0x14:
                    this._writeControl(0, value);
                    break;
                case 0x16:
                    this.channels[1].lengthCounter = 64 - (value & 0x3f);
                    break;
                case 0x17:
                    if ((value & 0xf8) === 0) this.channels[1].enabled = false;
                    break;
                case 0x19:
                    this._writeControl(1, value);
                    break;
                case 0x1a:
                    if ((value & 0x80) === 0) this.channels[2].enabled = false;
                    break;
                case 0x1b:
                    this.channels[2].lengthCounter = 256 - value;
                    break;
                case 0x1e:
                    this._writeControl(2, value);
                    break;
                case 0x20:
                    this.channels[3].lengthCounter = 64 - (value & 0x3f);
                    break;
                case 0x21:
                    if ((value & 0xf8) === 0) this.channels[3].enabled = false;
                    break;
                case 0x23:
                    this._writeControl(3, value);
                    break;
                default:
                    break;
            }
        }

        read(address) {
            const low = address & 0xff;

            if (low >= 0x30 && low <= 0x3f) {
                if (this.powered && this.channels[2].enabled) return 0xff;
                return this.waveRam[low - 0x30] & 0xff;
            }

            if (low === 0x26) {
                let value = (this.powered ? 0x80 : 0) | 0x70;
                if (this.channels[0].enabled) value |= 0x01;
                if (this.channels[1].enabled) value |= 0x02;
                if (this.channels[2].enabled) value |= 0x04;
                if (this.channels[3].enabled) value |= 0x08;
                return value & 0xff;
            }

            if (low < 0x10 || low > 0x25) return 0xff;
            return (this.regs[low] | READ_MASKS[low]) & 0xff;
        }

        // --- Rendering -------------------------------------------------------

        render(frames) {
            const output = new Float32Array(frames * 2);
            if (!this.powered || !this._hasAnyDac() && !this._anyChannelEnabled()) {
                return output;
            }

            const ticks = APU_TICKS_PER_SAMPLE;
            for (let frame = 0; frame < frames; frame += 1) {
                let accLeft = 0;
                let accRight = 0;
                for (let tick = 0; tick < ticks; tick += 1) {
                    this._tick();
                    const mixed = this._mix();
                    accLeft += mixed.left;
                    accRight += mixed.right;
                }
                const left = accLeft / ticks;
                const right = accRight / ticks;

                if (this._hasAnyDac()) {
                    const outLeft = left - this.capacitorLeft;
                    this.capacitorLeft = left - outLeft * HPF_CHARGE;
                    const outRight = right - this.capacitorRight;
                    this.capacitorRight = right - outRight * HPF_CHARGE;
                    output[frame * 2] = outLeft;
                    output[frame * 2 + 1] = outRight;
                }
            }
            return output;
        }

        // --- Power -----------------------------------------------------------

        _powerOn() {
            this.powered = true;
            this.frameStep = 0;
            this.frameTimer = FRAME_SEQUENCER_TICKS;
            for (const ch of this.channels) {
                ch.enabled = false;
                ch.freqValue = 0;
                ch.timer = 0;
                ch.volume = 0;
                ch.envDir = 0;
                ch.envPace = 0;
                ch.envTimer = 0;
            }
            const p1 = this.channels[0];
            p1.dutyPos = 0;
            p1.dutyStarted = false;
            p1.sweepShadow = 0;
            p1.sweepTimer = 0;
            p1.sweepEnabled = false;
            p1.sweepNegateUsed = false;
            const p2 = this.channels[1];
            p2.dutyPos = 0;
            p2.dutyStarted = false;
            this.channels[2].sample = 0;
            this.channels[2].wavePos = 0;
            this.channels[2].timer = 0;
            this.channels[3].lfsr = 0x7fff;
            this.channels[3].timer = 0;
        }

        _powerOff() {
            this.powered = false;
            // Clear all registers except AUDENA. Wave RAM is untouched. The
            // length counters remain available on DMG (see write()).
            for (let low = 0x10; low <= 0x25; low += 1) this.regs[low] = 0;
            for (const ch of this.channels) {
                ch.enabled = false;
                ch.lengthEnable = false;
                ch.freqValue = 0;
                ch.timer = 0;
                ch.volume = 0;
                ch.envDir = 0;
                ch.envPace = 0;
                ch.envTimer = 0;
            }
            const p1 = this.channels[0];
            p1.dutyPos = 0;
            p1.dutyStarted = false;
            p1.sweepShadow = 0;
            p1.sweepTimer = 0;
            p1.sweepEnabled = false;
            p1.sweepNegateUsed = false;
            const p2 = this.channels[1];
            p2.dutyPos = 0;
            p2.dutyStarted = false;
            this.channels[2].sample = 0;
            this.channels[2].wavePos = 0;
            this.channels[3].lfsr = 0x7fff;
            this.channels[3].timer = 0;
        }

        // --- Control / trigger ----------------------------------------------

        _writeControl(index, value) {
            const ch = this.channels[index];
            const base = ch.base;
            ch.lengthEnable = (value & 0x40) !== 0;
            if ((value & 0x80) === 0) return;

            if (ch.type === "pulse") {
                this._triggerPulse(index);
            } else if (ch.type === "wave") {
                this._triggerWave();
            } else {
                this._triggerNoise();
            }
        }

        _triggerPulse(index) {
            const ch = this.channels[index];
            const base = ch.base;
            const lengthLoad = this.regs[base + 1] & 0x3f;
            if (ch.lengthCounter === 0) ch.lengthCounter = 64 - lengthLoad;

            const freq = this._pulseFreq(base);
            ch.freqValue = freq;
            ch.timer = 2048 - freq;

            const env = this.regs[base + 2];
            ch.volume = env >> 4;
            ch.envDir = (env >> 3) & 1;
            ch.envPace = env & 7;
            ch.envTimer = ch.envPace || 8;
            ch.enabled = (env & 0xf8) !== 0;
            ch.dutyStarted = true;

            if (index === 0) {
                const sweep = this.regs[0x10];
                const pace = (sweep >> 4) & 7;
                const dir = (sweep >> 3) & 1;
                const shift = sweep & 7;
                ch.sweepShadow = freq;
                ch.sweepTimer = pace || 8;
                ch.sweepEnabled = pace !== 0 || shift !== 0;
                ch.sweepNegateUsed = false;
                if (shift !== 0) {
                    const next = this._sweepCalc(freq, dir, shift);
                    if (dir) ch.sweepNegateUsed = true;
                    if (next > 2047) ch.enabled = false;
                }
            }
        }

        _triggerWave() {
            const ch = this.channels[2];
            if (ch.lengthCounter === 0) {
                ch.lengthCounter = 256 - this.regs[0x1b];
            }
            const freq = this._waveFreq();
            ch.freqValue = freq;
            ch.timer = 2048 - freq;
            // Wave RAM index is reset, but the sample buffer is not refilled:
            // the last sample read keeps playing until the first new read
            // (index 1, the low nibble of byte 0).
            ch.wavePos = 0;
            ch.enabled = (this.regs[0x1a] & 0x80) !== 0;
        }

        _triggerNoise() {
            const ch = this.channels[3];
            if (ch.lengthCounter === 0) {
                ch.lengthCounter = 64 - (this.regs[0x20] & 0x3f);
            }
            const env = this.regs[0x21];
            ch.volume = env >> 4;
            ch.envDir = (env >> 3) & 1;
            ch.envPace = env & 7;
            ch.envTimer = ch.envPace || 8;
            ch.lfsr = 0x7fff;
            ch.timer = this._noisePeriod();
            ch.enabled = (env & 0xf8) !== 0;
        }

        // --- Period helpers --------------------------------------------------

        _pulseFreq(base) {
            return (this.regs[base + 3] & 0xff) | ((this.regs[base + 4] & 0x07) << 8);
        }

        _waveFreq() {
            return (this.regs[0x1d] & 0xff) | ((this.regs[0x1e] & 0x07) << 8);
        }

        _noisePeriod() {
            const reg = this.regs[0x22];
            const shift = (reg >> 4) & 0x0f;
            const divider = reg & 7;
            if (shift >= 14) return 0x7fffffff;
            const base = divider === 0 ? 2 : divider * 4; // APU ticks (8 or r*16 CPU cycles)
            return base << shift;
        }

        _sweepCalc(shadow, dir, shift) {
            const delta = shadow >> shift;
            return dir ? shadow - delta : shadow + delta;
        }

        // --- Frame sequencer -------------------------------------------------

        _clockLengths() {
            for (const ch of this.channels) {
                if (ch.lengthEnable && ch.lengthCounter > 0) {
                    ch.lengthCounter -= 1;
                    if (ch.lengthCounter === 0) ch.enabled = false;
                }
            }
        }

        _clockEnvelopes() {
            for (const index of [0, 1, 3]) {
                const ch = this.channels[index];
                if (!ch.enabled || ch.envPace === 0) continue;
                ch.envTimer -= 1;
                if (ch.envTimer > 0) continue;
                ch.envTimer = ch.envPace;
                if (ch.envDir) {
                    if (ch.volume < 15) ch.volume += 1;
                } else if (ch.volume > 0) {
                    ch.volume -= 1;
                }
            }
        }

        _clockSweep() {
            const ch = this.channels[0];
            if (ch.sweepTimer > 0) ch.sweepTimer -= 1;
            if (ch.sweepTimer > 0) return;

            const sweep = this.regs[0x10];
            const pace = (sweep >> 4) & 7;
            const dir = (sweep >> 3) & 1;
            const shift = sweep & 7;
            ch.sweepTimer = pace || 8;
            if (!ch.sweepEnabled || pace === 0) return;

            const next = this._sweepCalc(ch.sweepShadow, dir, shift);
            if (dir) ch.sweepNegateUsed = true;
            if (next > 2047) {
                ch.enabled = false;
                return;
            }
            if (shift === 0) return;

            ch.sweepShadow = next;
            ch.freqValue = next;
            this.regs[0x13] = next & 0xff;
            this.regs[0x14] = (this.regs[0x14] & 0xf8) | ((next >> 8) & 7);

            // The hardware runs the frequency calculation and overflow check a
            // second time immediately; the second result is not written back.
            const again = this._sweepCalc(next, dir, shift);
            if (again > 2047) ch.enabled = false;
        }

        // --- Channel clocks --------------------------------------------------

        _tick() {
            const pulse1 = this.channels[0];
            const pulse2 = this.channels[1];
            const wave = this.channels[2];
            const noise = this.channels[3];

            // Pulse channels are clocked at 1,048,576 Hz.
            pulse1.timer -= 1;
            if (pulse1.timer <= 0) {
                pulse1.timer = 2048 - pulse1.freqValue;
                if (pulse1.dutyStarted) pulse1.dutyPos = (pulse1.dutyPos + 1) & 7;
            }
            pulse2.timer -= 1;
            if (pulse2.timer <= 0) {
                pulse2.timer = 2048 - pulse2.freqValue;
                if (pulse2.dutyStarted) pulse2.dutyPos = (pulse2.dutyPos + 1) & 7;
            }

            // The wave channel divider runs at 2,097,152 Hz (twice per APU tick).
            for (let half = 0; half < 2; half += 1) {
                wave.timer -= 1;
                if (wave.timer <= 0) {
                    wave.timer = 2048 - wave.freqValue;
                    wave.wavePos = (wave.wavePos + 1) & 31;
                    const byte = this.waveRam[wave.wavePos >> 1];
                    wave.sample = wave.wavePos & 1 ? byte & 0x0f : byte >> 4;
                }
            }

            noise.timer -= 1;
            if (noise.timer <= 0) {
                const reg = this.regs[0x22];
                const shift = (reg >> 4) & 0x0f;
                if (shift >= 14) {
                    noise.timer = 0x7fffffff;
                } else {
                    const divider = reg & 7;
                    noise.timer = (divider === 0 ? 2 : divider * 4) << shift;
                    const bit = (noise.lfsr ^ (noise.lfsr >> 1)) & 1;
                    noise.lfsr = (noise.lfsr >> 1) | (bit << 14);
                    if (reg & 0x08) {
                        noise.lfsr = (noise.lfsr & ~0x40) | (bit << 6);
                    }
                }
            }

            this.frameTimer -= 1;
            if (this.frameTimer <= 0) {
                this.frameTimer += FRAME_SEQUENCER_TICKS;
                const step = this.frameStep;
                this.frameStep = (step + 1) & 7;
                if ((step & 1) === 0) this._clockLengths();
                if (step === 2 || step === 6) this._clockSweep();
                if (step === 7) this._clockEnvelopes();
            }
        }

        // --- Mixer -----------------------------------------------------------

        _dacOn(index) {
            if (index === 2) return (this.regs[0x1a] & 0x80) !== 0;
            return (this.regs[this.channels[index].base + 2] & 0xf8) !== 0;
        }

        _hasAnyDac() {
            return (
                this._dacOn(0) ||
                this._dacOn(1) ||
                this._dacOn(2) ||
                this._dacOn(3)
            );
        }

        _anyChannelEnabled() {
            return (
                this.channels[0].enabled ||
                this.channels[1].enabled ||
                this.channels[2].enabled ||
                this.channels[3].enabled
            );
        }

        _digitalOutput(index) {
            const ch = this.channels[index];
            if (!ch.enabled) return 0;

            if (ch.type === "pulse") {
                const duty = (this.regs[ch.base + 1] >> 6) & 3;
                const pattern = DUTY_PATTERNS[duty];
                const high = (pattern >> (7 - ch.dutyPos)) & 1;
                return high ? ch.volume : 0;
            }

            if (ch.type === "wave") {
                const level = (this.regs[0x1c] >> 5) & 3;
                if (level === 0) return 0;
                if (level === 1) return ch.sample;
                if (level === 2) return ch.sample >> 1;
                return ch.sample >> 2;
            }

            // Noise: bit 0 of the LFSR is inverted for the output.
            return ch.lfsr & 1 ? 0 : ch.volume;
        }

        _mix() {
            const nr51 = this.regs[0x25];
            const nr50 = this.regs[0x24];
            const leftVolume = ((nr50 >> 4) & 7) + 1;
            const rightVolume = (nr50 & 7) + 1;
            let left = 0;
            let right = 0;

            for (let index = 0; index < 4; index += 1) {
                if (!this._dacOn(index)) continue;
                const digital = this._digitalOutput(index);
                // DAC transfer curve: digital 0 -> analog +1, digital 15 -> -1.
                const analog = (7.5 - digital) / 7.5;
                if (nr51 & (1 << (4 + index))) left += analog;
                if (nr51 & (1 << index)) right += analog;
            }

            left = (left * leftVolume) / 8 / 4;
            right = (right * rightVolume) / 8 / 4;
            return { left, right };
        }
    }

    // ------------------------------------------------------------------------
    // Browser engine: a pool of DMG APU chips rendered ahead into the shared
    // PCM AudioWorklet queue, with the studio's sequencer driving real NRxx
    // register writes (triggers, envelopes, sweep, panning, note-offs).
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
    const WAVE_KINDS = ["bass", "organ", "strings", "pad", "ensemble"];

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
        if (WAVE_KINDS.includes(kind)) return "wave";
        if (kind) return "pulse";
        if (/(snare|hat|clap|shaker|rim|noise|glitch)/.test(key)) return "noise";
        if (/(bass|pad|strings|organ)/.test(key)) return "wave";
        if (/kick/.test(key)) return "kick";
        return "pulse";
    }

    function pulseDuty(kind) {
        if (kind === "bell" || kind === "mallet" || kind === "fx") return 1; // 25%
        if (kind === "guitar" || kind === "pluck" || kind === "piano") return 3; // 75%
        return 2; // 50%
    }

    function waveSamplesFor(kind) {
        const samples = new Array(32);
        for (let i = 0; i < 32; i += 1) {
            let value;
            if (kind === "bass") {
                value = i & 15; // saw
            } else if (kind === "organ" || kind === "ensemble") {
                const phase = (Math.PI * 2 * i) / 32;
                value = Math.round(
                    7.5 +
                        7.5 *
                            (0.6 * Math.sin(phase) +
                                0.28 * Math.sin(phase * 2) +
                                0.12 * Math.sin(phase * 3)),
                );
            } else if (kind === "strings" || kind === "pad") {
                value = Math.round(
                    7.5 + 7.5 * Math.sin((Math.PI * 2 * i) / 32),
                );
            } else {
                value = i < 16 ? i : 31 - i; // triangle
            }
            samples[i] = clamp(value, 0, 15);
        }
        return samples;
    }

    function noiseRegister(kind, pitch) {
        let shift = 2;
        let width = 0;
        let divider = 1;
        if (kind === "hat") {
            shift = 2;
            divider = 0;
        } else if (kind === "rim") {
            shift = 1;
            width = 1;
            divider = 0;
        } else if (kind === "clap") {
            shift = 2;
            divider = 2;
        } else if (kind === "shaker") {
            shift = 1;
            divider = 2;
        } else if (kind === "fx") {
            shift = 2;
            divider = 3;
        } else if (kind === "snare") {
            shift = 2;
            divider = 1;
        }
        const pitchSteps =
            pitch > 0 ? Math.round(Math.log2(Math.max(1e-6, pitch))) : 0;
        shift = clamp(shift - pitchSteps, 0, 13);
        return (shift << 4) | (width << 3) | (divider & 7);
    }

    function pulsePeriodFor(freq) {
        const hz = clamp(freq, 64, 131072);
        return clamp(Math.round(2048 - 131072 / hz), 0, 2047);
    }

    function wavePeriodFor(freq) {
        const hz = clamp(freq, 32, 65536);
        return clamp(Math.round(2048 - 65536 / hz), 0, 2047);
    }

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

    class GbApuPool {
        constructor(ctx, destination, callbacks = {}, chipCount = 4) {
            this.ctx = ctx;
            this.destination = destination;
            this.onStatus = callbacks.onStatus || (() => {});
            this.onVoice = callbacks.onVoice || (() => {});
            this.chipCount = chipCount;
            this.cores = [];
            this.voices = [];
            this.routing = new Uint8Array(chipCount);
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
                if (
                    !window.GameBoyApu ||
                    typeof window.GameBoyApu.GbApu !== "function"
                ) {
                    throw new Error("Game Boy APU core is missing.");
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
                this.cores = Array.from(
                    { length: this.chipCount },
                    () => new window.GameBoyApu.GbApu(),
                );
                this.voices = Array.from({ length: this.chipCount }, () => [
                    null,
                    null,
                    null,
                    null,
                ]);
                this.resetCores();
                this.ready = true;
                this.loading = false;
                this.renderCursor = this.ctx.currentTime + 0.05;
                this.renderTimer = window.setInterval(
                    () => this.renderAhead(),
                    20,
                );
                this.onStatus(
                    `DMG APU · READY · ${this.chipCount} × 4 CH`,
                    true,
                );
                const queued = this.waitingTriggers.splice(0);
                queued.forEach((event) => this.queueTrigger(event));
                this.renderAhead();
            } catch (error) {
                if (this.disposed) return;
                this.loading = false;
                this.disabled = true;
                console.warn("DMG APU initialization failed:", error);
                this.onStatus("DMG APU · FALLBACK", false);
            }
        }

        resetCores() {
            for (const core of this.cores) {
                core.reset();
                core.write(0xff26, 0x80); // power on
                core.write(0xff24, 0x77); // NR50: full master volume
                core.write(0xff25, 0x00); // NR51: silent until voices route
            }
            this.routing.fill(0);
            this.voices.forEach((slots) => slots.fill(null));
        }

        updateSettings(master) {
            if (Number.isFinite(Number(master))) {
                this.master = clamp(Number(master), 0, 1);
            }
        }

        reset() {
            if (!this.ready) return;
            this.worklet?.port.postMessage({ type: "clear" });
            this.events = [];
            this.resetCores();
            this.renderCursor = this.ctx.currentTime + 0.05;
            this.onStatus("DMG APU · RESET", true);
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
            const sustained = SUSTAINED_KINDS.includes(kind);
            const requested = Number(params.durationSeconds);
            const baseDuration =
                requested > 0
                    ? requested
                    : sustained
                      ? 0.22
                      : recipe?.duration || 0.22;
            const duration = Math.max(0.045, baseDuration);

            const note = {
                event,
                recipe,
                kind,
                channel: channelKindFor(event.soundId, event.trackId),
                at: start,
                endAt: start + duration,
                duration,
                chip: -1,
                slot: -1,
            };
            this.events.push(
                { type: "note-on", at: start, note },
                { type: "note-off", at: start + duration, note },
            );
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
                this.renderSegment(
                    Math.max(0.001, target - this.renderCursor),
                );
            }
        }

        renderSegment(seconds) {
            const frames = Math.max(1, Math.round(seconds * OUTPUT_RATE));
            const actualSeconds = frames / OUTPUT_RATE;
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

        applyEvent(entry) {
            const note = entry.note;
            if (entry.type === "note-on") {
                const target = this.allocateChannel(note);
                this.programNote(note, target.chip, target.slot);
                this.onVoice(note.event.trackId);
                return;
            }
            if (note.chip < 0) return;
            if (this.voices[note.chip][note.slot] !== note) return;
            this.silenceSlot(note.chip, note.slot);
            this.voices[note.chip][note.slot] = null;
        }

        allocateChannel(note) {
            let slots;
            if (note.channel === "kick") slots = [0];
            else if (note.channel === "wave") slots = [2];
            else if (note.channel === "noise") slots = [3];
            else slots = [0, 1];

            let candidate = null;
            for (let chip = 0; chip < this.chipCount; chip += 1) {
                for (const slot of slots) {
                    const voice = this.voices[chip][slot];
                    if (!voice || voice.endAt <= note.at) {
                        return { chip, slot };
                    }
                    if (
                        !candidate ||
                        voice.endAt < candidate.voice.endAt ||
                        (voice.endAt === candidate.voice.endAt &&
                            voice.startedAt < candidate.voice.startedAt)
                    ) {
                        candidate = { chip, slot, voice };
                    }
                }
            }
            return { chip: candidate.chip, slot: candidate.slot };
        }

        programNote(note, chip, slot) {
            const core = this.cores[chip];
            const event = note.event;
            const params = event.params || {};
            const recipe = note.recipe;
            const kind = note.kind;
            const baseTone = Number(recipe?.tone) || 440;
            const pitch = Number(event.pitch) > 0 ? Number(event.pitch) : 1;
            const volume = clamp(
                Number(event.volume ?? 0.7) *
                    Math.max(0, 1 + Number(params.volume || 0)),
                0,
                1,
            );
            const pan = clamp(Number(event.pan || 0), -1, 1);
            const initialVolume = clamp(Math.round(volume * 15), 1, 15);
            const envPace = clamp(
                Math.round(
                    (note.duration * 64) / Math.max(1, initialVolume),
                ),
                1,
                7,
            );

            // Route this hardware channel (NR51) to the track's pan position.
            const leftBit = 1 << (4 + slot);
            const rightBit = 1 << slot;
            let routing = this.routing[chip] & ~(leftBit | rightBit);
            if (pan <= 0.25) routing |= leftBit;
            if (pan >= -0.25) routing |= rightBit;
            this.routing[chip] = routing & 0xff;
            core.write(0xff25, this.routing[chip]);

            if (slot === 0 || slot === 1) {
                const base = slot === 0 ? 0x10 : 0x15;
                const isKick = kind === "kick" && slot === 0;
                if (slot === 0) {
                    // NR10 sweep: pulse 1 kick uses hardware period sweep down.
                    core.write(0xff10, isKick ? 0x1a : 0x00);
                }
                const duty = isKick ? 2 : pulseDuty(kind);
                const freq = isKick
                    ? clamp(baseTone * 4 * pitch, 96, 1600)
                    : baseTone * pitch;
                const period = pulsePeriodFor(freq);
                core.write(base + 1, (duty << 6) & 0xff);
                core.write(base + 2, (initialVolume << 4) | envPace);
                core.write(base + 3, period & 0xff);
                core.write(base + 4, 0x80 | ((period >> 8) & 0x07));
            } else if (slot === 2) {
                const samples = waveSamplesFor(kind);
                const freq = clamp(baseTone * pitch, 32, 65536);
                const period = wavePeriodFor(freq);
                const level = volume > 0.66 ? 1 : volume > 0.33 ? 2 : 3;
                core.write(0xff1a, 0x00); // DAC off before touching wave RAM
                for (let index = 0; index < 16; index += 1) {
                    core.write(
                        0xff30 + index,
                        (samples[index * 2] << 4) | samples[index * 2 + 1],
                    );
                }
                core.write(0xff1b, 0);
                core.write(0xff1c, level << 5);
                core.write(0xff1d, period & 0xff);
                core.write(0xff1a, 0x80); // CH3 DAC on
                core.write(0xff1e, 0x80 | ((period >> 8) & 0x07));
            } else {
                const poly = noiseRegister(kind, pitch);
                core.write(0xff20, 0);
                core.write(0xff21, (initialVolume << 4) | envPace);
                core.write(0xff22, poly);
                core.write(0xff23, 0x80);
            }

            note.chip = chip;
            note.slot = slot;
            this.voices[chip][slot] = note;
        }

        silenceSlot(chip, slot) {
            const core = this.cores[chip];
            // Disable the channel's DAC, which turns the hardware channel off.
            if (slot === 0) core.write(0xff12, 0x00);
            else if (slot === 1) core.write(0xff17, 0x00);
            else if (slot === 2) core.write(0xff1a, 0x00);
            else core.write(0xff21, 0x00);
        }

        dispose() {
            this.disposed = true;
            if (this.renderTimer) window.clearInterval(this.renderTimer);
            this.renderTimer = null;
            this.worklet?.disconnect();
            this.worklet = null;
            this.ready = false;
            this.events = [];
            this.cores = [];
        }
    }

    // ------------------------------------------------------------------------
    // Offline song renderer. It uses the same GbApuPool note programming,
    // routing, channel allocation, and hardware envelopes as live playback,
    // then resamples the 32 kHz output and writes 16-bit stereo WAV bytes.
    // ------------------------------------------------------------------------

    function offlineChannelFor(kind) {
        if (NOISE_KINDS.includes(kind)) return "noise";
        if (kind === "kick") return "kick";
        if (WAVE_KINDS.includes(kind)) return "wave";
        return "pulse";
    }

    function encodeStereoWav(samples, sampleRate) {
        const frames = Math.max(1, Math.floor(samples.length / 2));
        const bytes = new Uint8Array(44 + frames * 4);
        const view = new DataView(bytes.buffer);
        const text = (offset, value) => {
            for (let i = 0; i < value.length; i += 1) bytes[offset + i] = value.charCodeAt(i);
        };
        text(0, "RIFF");
        view.setUint32(4, bytes.length - 8, true);
        text(8, "WAVE");
        text(12, "fmt ");
        view.setUint32(16, 16, true);
        view.setUint16(20, 1, true);
        view.setUint16(22, 2, true);
        view.setUint32(24, sampleRate, true);
        view.setUint32(28, sampleRate * 4, true);
        view.setUint16(32, 4, true);
        view.setUint16(34, 16, true);
        text(36, "data");
        view.setUint32(40, frames * 4, true);
        for (let i = 0; i < frames * 2; i += 1) {
            const v = clamp(samples[i], -1, 1);
            view.setInt16(44 + i * 2, v < 0 ? Math.round(v * 32768) : Math.round(v * 32767), true);
        }
        return bytes;
    }

    function renderSongWav(options = {}) {
        const notes = Array.isArray(options.notes) ? options.notes : [];
        const chipCount = 4;
        const master = clamp(Number(options.master ?? 0.85), 0, 1);
        const rate = OUTPUT_RATE;
        const pool = Object.create(GbApuPool.prototype);
        pool.cores = Array.from({ length: chipCount }, () => new GbApu());
        pool.chipCount = chipCount;
        pool.routing = new Uint8Array(chipCount);
        pool.voices = Array.from({ length: chipCount }, () => [null, null, null, null]);
        pool.onStatus = () => {};
        pool.onVoice = () => {};
        pool.disabled = false;
        pool.resetCores();

        const events = [];
        let maxEnd = 0;
        for (const note of notes) {
            if (!note) continue;
            const at = Math.max(0, Number(note.at) || 0);
            const duration = Math.max(0.045, Number(note.duration) || 0.22);
            const kind = note.kind || "lead";
            const channel = offlineChannelFor(kind);
            const freq = clamp(Number(note.freq) || 440, 16, 16000);
            const baseTone = Number(note.baseTone) || freq;
            const pitchRatio = Number(note.pitchRatio);
            const pitch = pitchRatio > 0 ? pitchRatio : freq / Math.max(1, baseTone);
            const event = {
                trackId: note.trackId || "track",
                soundId: note.soundId || "",
                pitch,
                params: { volume: 0 },
                volume: Number(note.volume ?? 0.7),
                pan: Number(note.pan) || 0,
                fx: null,
            };
            const entry = {
                event,
                recipe: { kind, tone: baseTone, duration },
                kind,
                channel,
                at,
                endAt: at + duration,
                duration,
                chip: -1,
                slot: -1,
            };
            events.push(
                { type: "note-on", at, note: entry },
                { type: "note-off", at: at + duration, note: entry },
            );
            maxEnd = Math.max(maxEnd, at + duration);
        }
        events.sort((a, b) => a.at - b.at);

        const seconds = Math.max(Number(options.seconds) || 0, maxEnd + 0.2, 0.15);
        const frames = Math.ceil(seconds * rate);
        const mix = new Float32Array(frames * 2);
        let cursor = 0;
        let index = 0;
        while (cursor < frames) {
            while (index < events.length && Math.round(events[index].at * rate) <= cursor) {
                pool.applyEvent(events[index]);
                index += 1;
            }
            const nextFrame =
                index < events.length
                    ? Math.min(frames, Math.max(cursor + 1, Math.round(events[index].at * rate)))
                    : frames;
            const count = Math.max(1, nextFrame - cursor);
            for (const core of pool.cores) {
                const pcm = core.render(count);
                for (let i = 0; i < pcm.length && i < count * 2; i += 1) {
                    mix[cursor * 2 + i] += pcm[i];
                }
            }
            cursor += count;
        }
        for (let i = 0; i < mix.length; i += 1) {
            mix[i] *= master;
        }
        const targetRate = clamp(Number(options.sampleRate) || 44100, 8000, 96000);
        const finalMix =
            targetRate === rate
                ? mix
                : resampleStereo(mix, Math.max(1, Math.round((frames * targetRate) / rate)));
        for (let i = 0; i < finalMix.length; i += 1) {
            finalMix[i] = clamp(finalMix[i], -1, 1);
        }
        return encodeStereoWav(finalMix, targetRate);
    }

    return {
        CPU_CLOCK,
        APU_CLOCK,
        OUTPUT_RATE,
        DUTY_PATTERNS,
        GbApu,
        GbApuPool,
        channelKindFor,
        noiseRegister,
        pulsePeriodFor,
        wavePeriodFor,
        waveSamplesFor,
        renderSongWav,
    };
});
