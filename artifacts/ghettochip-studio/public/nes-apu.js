/*
 * NES 2A03 APU emulation for Chiptune Studio.
 *
 * This is an original, register-level model of the NTSC Ricoh 2A03 audio
 * hardware used in the Nintendo Entertainment System. It models both pulse
 * channels (duty, envelopes, length counters, and sweep units), the triangle
 * channel (32-step sequencer, linear and length counters), the noise channel
 * (15-bit LFSR in long and periodic modes), the DMC delta-modulation channel
 * (timer, sample buffer, memory reader, and 7-bit output counter), the frame
 * counter, the nonlinear DAC mixer, and the NES output filters. The chip runs
 * at the real 1.789773 MHz CPU clock and is box-filtered to 44,100 Hz stereo
 * output, then resampled to the browser audio rate by the shared worklet.
 *
 * Register behavior and timing follow the public NESdev Wiki hardware
 * documentation. The emulator writes real $4000-$4017 registers; it does not
 * shape audio with oscillators or bit-crusher effects.
 */
(function (root, factory) {
    if (typeof module === "object" && module.exports) {
        module.exports = factory();
    } else {
        root.NesApu = factory();
    }
})(typeof self !== "undefined" ? self : this, function () {
    "use strict";

    const CPU_CLOCK = 1789773; // NTSC 2A03 CPU clock
    const OUTPUT_RATE = 44100;
    const CYCLES_PER_SAMPLE = CPU_CLOCK / OUTPUT_RATE;
    const HPF_ALPHA = Math.exp((-2 * Math.PI * 90) / OUTPUT_RATE);
    const LPF_ALPHA = 1 - Math.exp((-2 * Math.PI * 14000) / OUTPUT_RATE);

    const LENGTH_TABLE = [
        10, 254, 20, 2, 40, 4, 80, 6, 160, 8, 60, 10, 14, 12, 26, 14,
        12, 16, 24, 18, 48, 20, 96, 22, 192, 24, 72, 26, 16, 28, 32, 30,
    ];
    const DUTY_TABLES = [
        [0, 1, 0, 0, 0, 0, 0, 0], // 12.5%
        [0, 1, 1, 0, 0, 0, 0, 0], // 25%
        [0, 1, 1, 1, 1, 0, 0, 0], // 50%
        [1, 0, 0, 1, 1, 1, 1, 1], // 25% negated (75% high)
    ];
    const TRIANGLE_SEQUENCE = [
        15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0,
        0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15,
    ];
    const NOISE_PERIODS = [
        4, 8, 16, 32, 64, 96, 128, 160, 202, 254, 380, 508, 762, 1016, 2034,
        4068,
    ];
    const DMC_PERIODS = [
        428, 380, 340, 320, 286, 254, 226, 214, 190, 160, 142, 128, 106, 84,
        72, 54,
    ];

    // Pulse DAC table: pulse_out = 95.88 / (8128 / n + 100).
    const PULSE_TABLE = new Float32Array(31);
    for (let n = 1; n <= 30; n += 1) {
        PULSE_TABLE[n] = 95.88 / (8128 / n + 100);
    }

    // Exact nonlinear TND mixer table, indexed by (triangle, noise, dmc).
    const TND_TABLE = new Float32Array(16 * 16 * 128);
    for (let tri = 0; tri < 16; tri += 1) {
        for (let noise = 0; noise < 16; noise += 1) {
            for (let dmc = 0; dmc < 128; dmc += 1) {
                const denom =
                    tri / 8227 + noise / 12241 + dmc / 22638;
                const index = (tri * 16 + noise) * 128 + dmc;
                TND_TABLE[index] =
                    denom > 0 ? 159.79 / (1 / denom + 100) : 0;
            }
        }
    }

    function clamp(value, min, max) {
        return value < min ? min : value > max ? max : value;
    }

    function createPulse(channel) {
        return {
            channel, // 1 or 2; pulse 1 uses ones' complement sweep negation
            duty: 0,
            halt: false,
            constant: false,
            volumeParam: 0,
            envStart: false,
            envDivider: 0,
            envDecay: 0,
            length: 0,
            timer: 0,
            timerPeriod: 0,
            periodLow: 0,
            periodHigh: 0,
            seqIndex: 0,
            sweepEnabled: false,
            sweepPeriod: 0,
            sweepNegate: false,
            sweepShift: 0,
            sweepReload: false,
            sweepDivider: 0,
        };
    }

    function createTriangle() {
        return {
            control: false, // bit 7 of $4008: halt length + linear control
            reloadValue: 0, // bits 6-0 of $4008
            linearReload: false,
            linear: 0,
            length: 0,
            timer: 0,
            timerPeriod: 0,
            periodLow: 0,
            periodHigh: 0,
            seqIndex: 0,
        };
    }

    function createNoise() {
        return {
            mode: false, // false: 32767-step; true: 93-step periodic
            periodIndex: 0,
            halt: false,
            constant: false,
            volumeParam: 0,
            envStart: false,
            envDivider: 0,
            envDecay: 0,
            length: 0,
            timer: 0,
            lfsr: 1,
        };
    }

    function createDmc() {
        return {
            irqEnable: false,
            loop: false,
            rateIndex: 0,
            outputLevel: 0,
            timer: 0,
            addressCounter: 0xc000,
            bytesRemaining: 0,
            sampleAddress: 0,
            sampleLength: 0,
            buffer: 0,
            bufferFull: false,
            shiftRegister: 0,
            bitsRemaining: 0,
            irqFlag: false,
        };
    }

    class NesApu {
        constructor() {
            // DMC samples live in CPU address space; only $C000-$FFFF is read.
            this.memory = new Uint8Array(0x10000);
            this.reset();
        }

        reset() {
            this.pulse1 = createPulse(1);
            this.pulse2 = createPulse(2);
            this.triangle = createTriangle();
            this.noise = createNoise();
            this.dmc = createDmc();
            this.enableFlags = 0; // bits 0-4 of $4015 as last written
            this.frameMode = false; // false: 4-step; true: 5-step
            this.irqInhibit = false; // power-up $4017 = $00: frame IRQ enabled
            this.frameCycle = 0;
            this.frameResetDelay = 0;
            this.frameIrq = false;
            this.phase = 0;
            this.cycleRemainder = 0;
            this.hpfPrevInput = this._mix();
            this.hpfOutput = 0;
            this.lpfOutput = 0;
        }

        // --- Public chip bus -------------------------------------------------

        isActive() {
            return (
                this.pulse1.length > 0 ||
                this.pulse2.length > 0 ||
                this.triangle.length > 0 ||
                this.noise.length > 0 ||
                this.dmc.bytesRemaining > 0 ||
                this.dmc.bitsRemaining > 0 ||
                this.dmc.outputLevel !== 0
            );
        }

        loadMemory(address, data) {
            const start = address & 0xffff;
            for (let i = 0; i < data.length && start + i < 0x10000; i += 1) {
                this.memory[start + i] = data[i] & 0xff;
            }
        }

        write(address, value) {
            const addr = address & 0xffff;
            if (addr < 0x4000 || addr > 0x4017) return;
            value &= 0xff;

            switch (addr) {
                case 0x4000:
                    this._writePulseControl(this.pulse1, value);
                    break;
                case 0x4001:
                    this._writePulseSweep(this.pulse1, value);
                    break;
                case 0x4002:
                    this._writePulseTimerLow(this.pulse1, value);
                    break;
                case 0x4003:
                    this._writePulseTimerHigh(this.pulse1, value, 0x01);
                    break;
                case 0x4004:
                    this._writePulseControl(this.pulse2, value);
                    break;
                case 0x4005:
                    this._writePulseSweep(this.pulse2, value);
                    break;
                case 0x4006:
                    this._writePulseTimerLow(this.pulse2, value);
                    break;
                case 0x4007:
                    this._writePulseTimerHigh(this.pulse2, value, 0x02);
                    break;
                case 0x4008:
                    this._writeTriangleControl(value);
                    break;
                case 0x400a:
                    this._writeTriangleTimerLow(value);
                    break;
                case 0x400b:
                    this._writeTriangleTimerHigh(value);
                    break;
                case 0x400c:
                    this._writeNoiseControl(value);
                    break;
                case 0x400e:
                    this._writeNoisePeriod(value);
                    break;
                case 0x400f:
                    this._writeNoiseLength(value);
                    break;
                case 0x4010:
                    this._writeDmcFlags(value);
                    break;
                case 0x4011:
                    this.dmc.outputLevel = value & 0x7f;
                    break;
                case 0x4012:
                    this.dmc.sampleAddress = value;
                    break;
                case 0x4013:
                    this.dmc.sampleLength = value;
                    break;
                case 0x4015:
                    this._writeStatus(value);
                    break;
                case 0x4017:
                    this._writeFrameCounter(value);
                    break;
                default:
                    break;
            }
        }

        read(address) {
            const addr = address & 0xffff;
            if (addr !== 0x4015) return 0;

            let value = 0;
            if (this.pulse1.length > 0) value |= 0x01;
            if (this.pulse2.length > 0) value |= 0x02;
            if (this.triangle.length > 0) value |= 0x04;
            if (this.noise.length > 0) value |= 0x08;
            if (this.dmc.bytesRemaining > 0) value |= 0x10;
            if (this.frameIrq) value |= 0x40;
            if (this.dmc.irqFlag) value |= 0x80;

            // Reading $4015 acknowledges the frame interrupt.
            this.frameIrq = false;
            return value;
        }

        // --- Register writes ------------------------------------------------

        _writePulseControl(p, value) {
            p.duty = (value >> 6) & 3;
            p.halt = (value & 0x20) !== 0;
            p.constant = (value & 0x10) !== 0;
            p.volumeParam = value & 0x0f;
        }

        _writePulseSweep(p, value) {
            p.sweepEnabled = (value & 0x80) !== 0;
            p.sweepPeriod = (value >> 4) & 7;
            p.sweepNegate = (value & 0x08) !== 0;
            p.sweepShift = value & 7;
            p.sweepReload = true;
        }

        _updatePulsePeriod(p) {
            p.timerPeriod =
                ((p.periodHigh & 7) << 8) | (p.periodLow & 0xff);
        }

        _writePulseTimerLow(p, value) {
            p.periodLow = value;
            this._updatePulsePeriod(p);
        }

        _writePulseTimerHigh(p, value, enableMask) {
            p.periodHigh = value & 7;
            this._updatePulsePeriod(p);
            if (this.enableFlags & enableMask) {
                p.length = LENGTH_TABLE[(value >> 3) & 0x1f];
            }
            p.timer = p.timerPeriod;
            p.seqIndex = 0;
            p.envStart = true;
            p.sweepReload = true;
        }

        _writeTriangleControl(value) {
            this.triangle.control = (value & 0x80) !== 0;
            this.triangle.reloadValue = value & 0x7f;
        }

        _updateTrianglePeriod() {
            const t = this.triangle;
            t.timerPeriod =
                ((t.periodHigh & 7) << 8) | (t.periodLow & 0xff);
        }

        _writeTriangleTimerLow(value) {
            this.triangle.periodLow = value;
            this._updateTrianglePeriod();
        }

        _writeTriangleTimerHigh(value) {
            const t = this.triangle;
            t.periodHigh = value & 7;
            this._updateTrianglePeriod();
            if (this.enableFlags & 0x04) {
                t.length = LENGTH_TABLE[(value >> 3) & 0x1f];
            }
            t.linearReload = true;
        }

        _writeNoiseControl(value) {
            const n = this.noise;
            n.halt = (value & 0x20) !== 0;
            n.constant = (value & 0x10) !== 0;
            n.volumeParam = value & 0x0f;
        }

        _writeNoisePeriod(value) {
            const n = this.noise;
            n.mode = (value & 0x80) !== 0;
            n.periodIndex = value & 0x0f;
            n.timer = NOISE_PERIODS[n.periodIndex];
        }

        _writeNoiseLength(value) {
            const n = this.noise;
            if (this.enableFlags & 0x08) {
                n.length = LENGTH_TABLE[(value >> 3) & 0x1f];
            }
            n.envStart = true;
        }

        _writeDmcFlags(value) {
            const d = this.dmc;
            d.irqEnable = (value & 0x80) !== 0;
            d.loop = (value & 0x40) !== 0;
            d.rateIndex = value & 0x0f;
            if (!d.irqEnable) d.irqFlag = false;
        }

        _writeStatus(value) {
            const next = value & 0x1f;
            this.enableFlags = next;

            if (!(next & 0x01)) this.pulse1.length = 0;
            if (!(next & 0x02)) this.pulse2.length = 0;
            if (!(next & 0x04)) this.triangle.length = 0;
            if (!(next & 0x08)) this.noise.length = 0;

            // Any write to $4015 acknowledges the DMC interrupt.
            this.dmc.irqFlag = false;

            if (!(next & 0x10)) {
                this.dmc.bytesRemaining = 0;
            } else if (this.dmc.bytesRemaining === 0) {
                this._startDmcSample();
            }
        }

        _writeFrameCounter(value) {
            this.frameMode = (value & 0x80) !== 0;
            this.irqInhibit = (value & 0x40) !== 0;
            if (this.irqInhibit) this.frameIrq = false;
            // Hardware resets the sequencer 3-4 CPU cycles after the write.
            this.frameResetDelay = 3;
        }

        // --- DMC sample playback -------------------------------------------

        _startDmcSample() {
            const d = this.dmc;
            d.addressCounter = 0xc000 + ((d.sampleAddress & 0xff) << 6);
            d.bytesRemaining = d.sampleLength * 16 + 1;
            d.timer = DMC_PERIODS[d.rateIndex];
            if (!d.bufferFull) this._dmcFetch();
        }

        _dmcFetch() {
            const d = this.dmc;
            if (d.bufferFull || d.bytesRemaining === 0) return;

            d.buffer = this.memory[d.addressCounter & 0xffff];
            d.bufferFull = true;

            let next = (d.addressCounter + 1) & 0xffff;
            if (next === 0) next = 0x8000; // hardware address wrap
            d.addressCounter = next;

            d.bytesRemaining -= 1;
            if (d.bytesRemaining === 0) {
                if (d.loop) {
                    d.addressCounter =
                        0xc000 + ((d.sampleAddress & 0xff) << 6);
                    d.bytesRemaining = d.sampleLength * 16 + 1;
                } else if (d.irqEnable) {
                    d.irqFlag = true;
                }
            }
        }

        _clockDmc() {
            const d = this.dmc;
            d.timer -= 1;
            if (d.timer > 0) return;
            d.timer = DMC_PERIODS[d.rateIndex];

            if (d.bitsRemaining === 0) {
                if (!d.bufferFull) return;
                d.shiftRegister = d.buffer;
                d.bufferFull = false;
                d.bitsRemaining = 8;
                if (d.bytesRemaining > 0) this._dmcFetch();
            }

            const bit = d.shiftRegister & 1;
            d.shiftRegister >>= 1;
            d.bitsRemaining -= 1;
            if (bit) {
                if (d.outputLevel < 126) d.outputLevel += 2;
            } else if (d.outputLevel > 1) {
                d.outputLevel -= 2;
            }
        }

        // --- Channel clocks -------------------------------------------------

        _clockPulse(p) {
            p.timer -= 1;
            // Timer period is t + 1 APU cycles: reload after 0 wraps to -1.
            if (p.timer < 0) {
                p.timer = p.timerPeriod;
                p.seqIndex = (p.seqIndex + 1) & 7;
            }
        }

        _clockTriangle() {
            const t = this.triangle;
            t.timer -= 1;
            if (t.timer < 0) {
                t.timer = t.timerPeriod;
                if (t.length > 0 && t.linear > 0) {
                    t.seqIndex = (t.seqIndex + 1) & 31;
                }
            }
        }

        _clockNoise() {
            const n = this.noise;
            n.timer -= 1;
            if (n.timer <= 0) {
                n.timer = NOISE_PERIODS[n.periodIndex];
                const tap = n.mode ? 6 : 1;
                const feedback =
                    (n.lfsr & 1) ^ ((n.lfsr >> tap) & 1);
                n.lfsr = (n.lfsr >> 1) | (feedback << 14);
            }
        }

        // --- Frame counter --------------------------------------------------

        _clockFrame() {
            if (this.frameResetDelay > 0) {
                this.frameResetDelay -= 1;
                if (this.frameResetDelay === 0) {
                    this.frameCycle = 0;
                    if (this.frameMode) {
                        this._clockQuarter();
                        this._clockHalf();
                    }
                }
                return;
            }

            this.frameCycle += 1;
            const c = this.frameCycle;

            if (!this.frameMode) {
                // 4-step sequence: 60 Hz frame IRQ timer.
                if (c === 7457) {
                    this._clockQuarter();
                } else if (c === 14913) {
                    this._clockQuarter();
                    this._clockHalf();
                } else if (c === 22371) {
                    this._clockQuarter();
                } else if (c === 29828) {
                    if (!this.irqInhibit) this.frameIrq = true;
                } else if (c === 29829) {
                    this._clockQuarter();
                    this._clockHalf();
                    if (!this.irqInhibit) this.frameIrq = true;
                } else if (c >= 29830) {
                    if (!this.irqInhibit) this.frameIrq = true;
                    this.frameCycle = 0;
                }
            } else {
                // 5-step sequence: no frame IRQ.
                if (c === 7457) {
                    this._clockQuarter();
                } else if (c === 14913) {
                    this._clockQuarter();
                    this._clockHalf();
                } else if (c === 22371) {
                    this._clockQuarter();
                } else if (c === 37281) {
                    this._clockQuarter();
                    this._clockHalf();
                } else if (c >= 37282) {
                    this.frameCycle = 0;
                }
            }
        }

        _clockQuarter() {
            this._clockEnvelope(this.pulse1);
            this._clockEnvelope(this.pulse2);
            this._clockEnvelope(this.noise);

            const t = this.triangle;
            if (t.linearReload) {
                t.linear = t.reloadValue;
            } else if (t.linear > 0) {
                t.linear -= 1;
            }
            if (!t.control) t.linearReload = false;
        }

        _clockHalf() {
            if (!this.pulse1.halt && this.pulse1.length > 0) {
                this.pulse1.length -= 1;
            }
            if (!this.pulse2.halt && this.pulse2.length > 0) {
                this.pulse2.length -= 1;
            }
            if (!this.triangle.control && this.triangle.length > 0) {
                this.triangle.length -= 1;
            }
            if (!this.noise.halt && this.noise.length > 0) {
                this.noise.length -= 1;
            }
            this._clockSweep(this.pulse1);
            this._clockSweep(this.pulse2);
        }

        _clockEnvelope(ch) {
            if (!ch.envStart) {
                if (ch.envDivider === 0) {
                    ch.envDivider = ch.volumeParam;
                    if (ch.envDecay > 0) {
                        ch.envDecay -= 1;
                    } else if (ch.halt) {
                        ch.envDecay = 15;
                    }
                } else {
                    ch.envDivider -= 1;
                }
                return;
            }
            ch.envStart = false;
            ch.envDecay = 15;
            ch.envDivider = ch.volumeParam;
        }

        _sweepTarget(p) {
            const delta = p.timerPeriod >> p.sweepShift;
            const change = p.sweepNegate
                ? -(delta + (p.channel === 1 ? 1 : 0))
                : delta;
            return Math.max(0, p.timerPeriod + change);
        }

        _clockSweep(p) {
            const target = this._sweepTarget(p);
            const muted = p.timerPeriod < 8 || target > 0x7ff;

            if (
                p.sweepDivider === 0 &&
                p.sweepEnabled &&
                p.sweepShift > 0 &&
                !muted
            ) {
                p.timerPeriod = target;
                p.periodLow = target & 0xff;
                p.periodHigh = (target >> 8) & 7;
            }

            if (p.sweepDivider === 0 || p.sweepReload) {
                p.sweepDivider = p.sweepPeriod;
                p.sweepReload = false;
            } else {
                p.sweepDivider -= 1;
            }
        }

        // --- Mixer ----------------------------------------------------------

        _pulseOutput(p, enableMask) {
            if (!(this.enableFlags & enableMask)) return 0;
            if (p.length === 0) return 0;
            if (p.timerPeriod < 8) return 0;
            if (this._sweepTarget(p) > 0x7ff) return 0;
            if (!DUTY_TABLES[p.duty][p.seqIndex]) return 0;
            return p.constant ? p.volumeParam : p.envDecay;
        }

        _noiseOutput() {
            const n = this.noise;
            if (!(this.enableFlags & 0x08)) return 0;
            if (n.length === 0) return 0;
            if (n.lfsr & 1) return 0;
            return n.constant ? n.volumeParam : n.envDecay;
        }

        _mix() {
            const pulseSum =
                this._pulseOutput(this.pulse1, 0x01) +
                this._pulseOutput(this.pulse2, 0x02);
            const triangle = TRIANGLE_SEQUENCE[this.triangle.seqIndex];
            const noise = this._noiseOutput();
            const dmc = this.dmc.outputLevel;
            return (
                PULSE_TABLE[pulseSum] +
                TND_TABLE[(triangle * 16 + noise) * 128 + dmc]
            );
        }

        _tickCpu() {
            this._clockFrame();

            this.phase ^= 1;
            if (this.phase === 0) {
                // Pulse timers tick at the APU rate (CPU clock / 2).
                this._clockPulse(this.pulse1);
                this._clockPulse(this.pulse2);
            }

            this._clockTriangle();
            this._clockNoise();
            this._clockDmc();
        }

        // --- Rendering ------------------------------------------------------

        render(frames) {
            const output = new Float32Array(frames * 2);

            for (let frame = 0; frame < frames; frame += 1) {
                this.cycleRemainder += CYCLES_PER_SAMPLE;
                const ticks = Math.floor(this.cycleRemainder);
                this.cycleRemainder -= ticks;

                let sum = 0;
                for (let tick = 0; tick < ticks; tick += 1) {
                    this._tickCpu();
                    sum += this._mix();
                }
                const raw = ticks > 0 ? sum / ticks : this._mix();

                // Analog output stage: 90 Hz high-pass, then 14 kHz low-pass.
                const hp =
                    HPF_ALPHA *
                    (this.hpfOutput + raw - this.hpfPrevInput);
                this.hpfPrevInput = raw;
                this.hpfOutput = hp;
                this.lpfOutput += LPF_ALPHA * (hp - this.lpfOutput);

                const sample = this.lpfOutput;
                output[frame * 2] = sample;
                output[frame * 2 + 1] = sample;
            }
            return output;
        }
    }

    // ------------------------------------------------------------------------
    // Browser engine: a pool of 2A03 APU chips rendered ahead into the shared
    // PCM AudioWorklet queue, with the studio's sequencer driving real
    // $4000-$4017 register writes (triggers, envelopes, sweep, DMC, note-offs).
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
    const TRIANGLE_KINDS = ["bass", "organ", "strings", "pad", "ensemble"];
    const DMC_KICK_RATE_INDEX = 15; // 33,143.9 Hz DPCM bit rate, NTSC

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
        if (TRIANGLE_KINDS.includes(kind)) return "triangle";
        if (kind) return "pulse";
        if (/(snare|hat|clap|shaker|rim|noise|glitch)/.test(key)) return "noise";
        if (/(bass|pad|strings|organ)/.test(key)) return "triangle";
        if (/kick/.test(key)) return "kick";
        return "pulse";
    }

    function pulseDuty(kind) {
        if (kind === "bell" || kind === "mallet" || kind === "fx") return 1; // 25%
        if (kind === "guitar" || kind === "pluck" || kind === "piano") return 3; // 75%
        return 2; // 50%
    }

    function pulsePeriodFor(freq) {
        const hz = clamp(Number(freq) || 440, 55, 12000);
        return clamp(Math.round(CPU_CLOCK / (16 * hz) - 1), 8, 2047);
    }

    function trianglePeriodFor(freq) {
        const hz = clamp(Number(freq) || 220, 27.3, 16000);
        return clamp(Math.round(CPU_CLOCK / (32 * hz) - 1), 0, 2047);
    }

    function noiseRegister(kind, pitch) {
        let mode = 0;
        let index = 4;
        if (kind === "hat") {
            mode = 0;
            index = 2;
        } else if (kind === "snare") {
            mode = 0;
            index = 4;
        } else if (kind === "clap" || kind === "shaker") {
            mode = 0;
            index = 3;
        } else if (kind === "rim") {
            mode = 1; // periodic metallic mode
            index = 2;
        } else if (kind === "fx") {
            mode = 0;
            index = 5;
        }
        const pitchSteps = Math.round(
            Math.log2(Math.max(1e-6, Number(pitch) || 1)),
        );
        index = clamp(index - pitchSteps, 0, 15);
        return (mode << 7) | index;
    }

    // Build an original delta-modulated kick sample (not recorded audio).
    function buildKickDmcSample(tone = 57, duration = 0.3, snap = 0.2) {
        const rate = CPU_CLOCK / DMC_PERIODS[DMC_KICK_RATE_INDEX];
        const baseFreq = clamp(Number(tone) || 57, 35, 220);
        const seconds = clamp(Number(duration) || 0.3, 0.08, 0.6);
        const sampleCount = Math.max(8, Math.round(seconds * rate));
        const bitCount = Math.ceil(sampleCount / 8) * 8;
        const bytes = new Uint8Array(bitCount / 8);
        const clickAmount = clamp(Number(snap) || 0.2, 0, 1);
        let level = 64;
        let noiseSeed = 0x9e3779b9;

        for (let i = 0; i < bitCount; i += 1) {
            const t = i / rate;
            const pos = Math.min(1, t / seconds);
            const remain = Math.max(0, seconds - t);
            const fade = Math.min(1, remain / 0.03);
            const phase =
                2 *
                Math.PI *
                baseFreq *
                (t + (2.6 / 42) * (1 - Math.exp(-42 * t)));
            noiseSeed =
                (Math.imul(noiseSeed, 1664525) + 1013904223) >>> 0;
            const noise = (noiseSeed / 0xffffffff) * 2 - 1;
            const body =
                Math.sin(phase) * Math.exp(-t * 6.5) * (1 - pos * pos);
            const click = noise * Math.exp(-t * 150) * clickAmount * 0.85;
            const value = clamp(body * 0.95 + click, -1, 1);
            let target = Math.round((64 + value * 48) * fade);
            target = clamp(target, 0, 127);

            const bit = target > level ? 1 : 0;
            if (bit) {
                if (level < 126) level += 2;
            } else if (level > 1) {
                level -= 2;
            }
            if (bit) bytes[i >> 3] |= 1 << (i & 7);
        }
        return bytes;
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

    class NesApuPool {
        constructor(ctx, destination, callbacks = {}, chipCount = 4) {
            this.ctx = ctx;
            this.destination = destination;
            this.onStatus = callbacks.onStatus || (() => {});
            this.onVoice = callbacks.onVoice || (() => {});
            this.chipCount = chipCount;
            this.cores = [];
            this.voices = [];
            this.channelMasks = new Uint8Array(chipCount);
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
                if (
                    !window.NesApu ||
                    typeof window.NesApu.NesApu !== "function"
                ) {
                    throw new Error("NES 2A03 APU core is missing.");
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
                this.outputRate =
                    window.NesApu.OUTPUT_RATE || OUTPUT_RATE;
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
                    () => new window.NesApu.NesApu(),
                );
                this.resetCores();
                this.ready = true;
                this.loading = false;
                this.renderCursor = this.ctx.currentTime + 0.05;
                this.renderTimer = window.setInterval(
                    () => this.renderAhead(),
                    20,
                );
                this.onStatus(
                    `2A03 APU · READY · ${this.chipCount} × 5 CH`,
                    true,
                );
                const queued = this.waitingTriggers.splice(0);
                queued.forEach((event) => this.queueTrigger(event));
                this.renderAhead();
            } catch (error) {
                if (this.disposed) return;
                this.loading = false;
                this.disabled = true;
                console.warn("NES 2A03 APU initialization failed:", error);
                this.onStatus("2A03 APU · FALLBACK", false);
            }
        }

        resetCores() {
            this.channelMasks.fill(0);
            for (const core of this.cores) {
                core.reset();
                core.write(0x4015, 0x00); // silence and disable all channels
            }
            this.voices = Array.from({ length: this.chipCount }, () => [
                null,
                null,
                null,
                null,
                null,
            ]);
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
            this.onStatus("2A03 APU · RESET", true);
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
            const volume = clamp(
                Number(event.volume ?? 0.7) *
                    Math.max(0, 1 + Number(params.volume || 0)),
                0,
                1,
            );
            const initialVolume = clamp(Math.round(volume * 15), 1, 15);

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
                duty: 0,
                initialVolume,
            };
            this.events.push(
                { type: "note-on", at: start, note },
                { type: "note-off", at: start + duration, note },
            );

            // Software volume envelope through real $4000/$4004/$400C writes.
            if (note.channel !== "triangle" && note.channel !== "kick") {
                const mid = Math.max(1, Math.round(initialVolume * 0.62));
                const low = Math.max(1, Math.round(initialVolume * 0.32));
                if (mid < initialVolume) {
                    this.events.push({
                        type: "volume",
                        at: start + duration * 0.55,
                        note,
                        volume: mid,
                    });
                }
                if (low < mid) {
                    this.events.push({
                        type: "volume",
                        at: start + duration * 0.82,
                        note,
                        volume: low,
                    });
                }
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
                this.renderSegment(
                    Math.max(0.001, target - this.renderCursor),
                );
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

        allocateChannel(note) {
            let slots;
            if (note.channel === "kick") slots = [4];
            else if (note.channel === "triangle") slots = [2];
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

        applyEvent(entry) {
            const note = entry.note;
            if (entry.type === "note-on") {
                const target = this.allocateChannel(note);
                this.programNote(note, target.chip, target.slot);
                this.onVoice(note.event.trackId);
                return;
            }
            if (entry.type === "volume") {
                if (note.chip < 0) return;
                if (this.voices[note.chip][note.slot] !== note) return;
                this.applyVolume(note, entry.volume);
                return;
            }
            if (note.chip < 0) return;
            if (this.voices[note.chip][note.slot] !== note) return;
            this.silenceSlot(note.chip, note.slot);
            this.voices[note.chip][note.slot] = null;
        }

        applyVolume(note, volume) {
            const core = this.cores[note.chip];
            const level = volume & 0x0f;
            if (note.slot === 0) {
                core.write(0x4000, (note.duty << 6) | 0x30 | level);
            } else if (note.slot === 1) {
                core.write(0x4004, (note.duty << 6) | 0x30 | level);
            } else if (note.slot === 3) {
                core.write(0x400c, 0x30 | level);
            }
        }

        setChannelEnable(chip, bit, on) {
            const core = this.cores[chip];
            let mask = this.channelMasks[chip];

            // When the DMC has read its last byte, drop its enable bit before
            // writing $4015 so the core does not restart the finished sample.
            if (mask & 0x10) {
                const status = core.read(0x4015);
                if ((status & 0x10) === 0) mask &= ~0x10;
            }
            if (on) mask |= bit;
            else mask &= ~bit;
            this.channelMasks[chip] = mask;
            core.write(0x4015, mask);
        }

        programNote(note, chip, slot) {
            const core = this.cores[chip];
            const event = note.event;
            const recipe = note.recipe;
            const kind = note.kind;
            const baseTone = Number(recipe?.tone) || 440;
            const pitch =
                Number(event.pitch) > 0 ? Number(event.pitch) : 1;
            const initialVolume = note.initialVolume;

            note.chip = chip;
            note.slot = slot;

            if (slot === 0 || slot === 1) {
                this.setChannelEnable(chip, 1 << slot, true);
                const base = slot === 0 ? 0x4000 : 0x4004;
                const duty = pulseDuty(kind);
                const period = pulsePeriodFor(baseTone * pitch);
                note.duty = duty;

                core.write(base + 1, 0x08); // sweep off, negate avoids mute
                core.write(base, (duty << 6) | 0x30 | initialVolume);
                core.write(base + 2, period & 0xff);
                core.write(base + 3, 0x08 | ((period >> 8) & 7));
            } else if (slot === 2) {
                this.setChannelEnable(chip, 0x04, true);
                const period = trianglePeriodFor(baseTone * pitch);

                core.write(0x4008, 0xff); // control/halt + linear reload 127
                core.write(0x400a, period & 0xff);
                core.write(0x400b, 0x08 | ((period >> 8) & 7));
            } else if (slot === 3) {
                this.setChannelEnable(chip, 0x08, true);
                const periodReg = noiseRegister(kind, pitch);

                core.write(0x400c, 0x30 | initialVolume);
                core.write(0x400e, periodReg);
                core.write(0x400f, 0x08);
            } else {
                this.programDmcKick(note, chip, baseTone, pitch);
            }

            this.voices[chip][slot] = note;
        }

        programDmcKick(note, chip, baseTone, pitch) {
            const core = this.cores[chip];
            const seconds = clamp(note.duration, 0.08, 0.6);
            const bytes = buildKickDmcSample(
                baseTone * pitch,
                seconds,
                note.recipe?.snap ?? 0.2,
            );
            const lengthReg = clamp(
                Math.floor((bytes.length - 1) / 16),
                0,
                255,
            );
            const actualLength = lengthReg * 16 + 1;

            // Stop any previous DMC sample on this chip, then reload it.
            this.channelMasks[chip] &= ~0x10;
            core.write(0x4015, this.channelMasks[chip]);
            core.loadMemory(0xc000, bytes.subarray(0, actualLength));
            core.write(0x4010, DMC_KICK_RATE_INDEX & 0x0f);
            core.write(0x4011, 64); // center the 7-bit DMC counter
            core.write(0x4012, 0x00); // sample address $C000
            core.write(0x4013, lengthReg);
            this.channelMasks[chip] |= 0x10;
            core.write(0x4015, this.channelMasks[chip]);
        }

        silenceSlot(chip, slot) {
            const core = this.cores[chip];
            if (slot === 4) {
                this.channelMasks[chip] &= ~0x10;
                core.write(0x4015, this.channelMasks[chip]);
                core.write(0x4011, 0x00);
                return;
            }
            this.setChannelEnable(chip, 1 << slot, false);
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

    // ------------------------------------------------------------------------
    // Offline song renderer. It uses the same NesApuPool note programming,
    // channel allocation, and software volume envelope as live playback, then
    // writes 16-bit stereo WAV bytes at 44.1 kHz.
    // ------------------------------------------------------------------------

    function offlineChannelFor(kind) {
        if (NOISE_KINDS.includes(kind)) return "noise";
        if (kind === "kick") return "kick";
        if (TRIANGLE_KINDS.includes(kind)) return "triangle";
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
        const pool = Object.create(NesApuPool.prototype);
        pool.cores = Array.from({ length: chipCount }, () => new NesApu());
        pool.chipCount = chipCount;
        pool.channelMasks = new Uint8Array(chipCount);
        pool.voices = [];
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
            const volume = clamp(Number(note.volume ?? 0.7), 0, 1);
            const initialVolume = clamp(Math.round(volume * 15), 1, 15);
            const event = {
                trackId: note.trackId || "track",
                soundId: note.soundId || "",
                pitch,
                params: { volume: 0 },
                volume,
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
                duty: 0,
                initialVolume,
            };
            events.push(
                { type: "note-on", at, note: entry },
                { type: "note-off", at: at + duration, note: entry },
            );
            // Same software volume envelope as NesApuPool.queueTrigger.
            if (channel !== "triangle" && channel !== "kick") {
                const mid = Math.max(1, Math.round(initialVolume * 0.62));
                const low = Math.max(1, Math.round(initialVolume * 0.32));
                if (mid < initialVolume) {
                    events.push({ type: "volume", at: at + duration * 0.55, note: entry, volume: mid });
                }
                if (low < mid) {
                    events.push({ type: "volume", at: at + duration * 0.82, note: entry, volume: low });
                }
            }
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
            mix[i] = clamp(mix[i] * master, -1, 1);
        }
        const targetRate = clamp(Number(options.sampleRate) || rate, 8000, 96000);
        const finalMix =
            targetRate === rate
                ? mix
                : resampleStereo(mix, Math.max(1, Math.round((frames * targetRate) / rate)));
        return encodeStereoWav(finalMix, targetRate);
    }

    return {
        CPU_CLOCK,
        OUTPUT_RATE,
        LENGTH_TABLE,
        DUTY_TABLES,
        TRIANGLE_SEQUENCE,
        NOISE_PERIODS,
        DMC_PERIODS,
        PULSE_TABLE,
        TND_TABLE,
        NesApu,
        NesApuPool,
        channelKindFor,
        pulseDuty,
        noiseRegister,
        pulsePeriodFor,
        trianglePeriodFor,
        buildKickDmcSample,
        renderSongWav,
    };
});
