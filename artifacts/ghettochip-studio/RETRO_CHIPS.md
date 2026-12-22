# Extra retro chip models

Chiptune Studio includes seven additional chip backends in
`public/retro-chips.js`, loaded by `public/studio/index.html` and selected in
the `SYSTEM` switcher:

| System option | Id | Cores × hardware channels |
| --- | --- | --- |
| `GENESIS · YM2612 + PSG` | `genesis_ym2612` | 3 × 10 (6 FM + 3 PSG tone + 1 PSG noise) |
| `MASTER SYSTEM · SN76489` | `sms_sn76489` | 4 × 4 (3 tone + noise) |
| `PC ENGINE · HuC6280` | `pc_engine_huc6280` | 4 × 6 (4 wave + 2 noise) |
| `C64 · SID 6581` | `commodore_sid` | 4 × 3 |
| `ATARI · POKEY` | `atari_pokey` | 4 × 4 |
| `MSX / ZX · AY-3-8910` | `ay38910` | 4 × 4 (3 tone + noise) |
| `ARCADE · YM2151 FM` | `arcade_ym2151` | 2 × 8 |

The code is original and written for this project. No third-party emulator
source, game ROMs, or commercial sound samples are included. Output is
rendered at 44,100 Hz stereo and sent through the shared `spc-pcm-output`
AudioWorklet queue, then resampled to the browser audio rate.

## Emulated hardware

- **SN76489:** 3.579545 MHz NTSC master clock; three 10-bit square tone
  counters; 16-step 2 dB attenuation; 15/16-bit LFSR white and periodic noise
  with the four shift rates; outputs are low-pass filtered at 10.5 kHz.
- **AY-3-8910:** 1.7897725 MHz clock; three 12-bit square tone generators
  (clock / 16 × period); 17-bit noise LFSR with taps 0 and 3; 16-level
  logarithmic volume table; 16-step envelope generator with continue, attack,
  alternate, and hold modes; register-level writes for tone, noise, mixer,
  volume, and envelope registers.
- **POKEY:** 1.7897725 MHz master clock, 64 kHz channel base (clock / 28); four
  8-bit clock dividers; pure square tone; 4-, 5-, 9-, and 17-bit polynomial
  counters and combined distortion modes; 4-bit volume per channel.
- **HuC6280 PSG:** 3.579545 MHz PSG clock; six channels with 32-step 5-bit
  waveforms (clock / (32 × (divider + 1))); 5-bit channel volume; per-channel
  stereo balance; LFSR noise mode on channels 5 and 6.
- **SID 6581:** 985,248 Hz clock; three 24-bit phase accumulators; triangle,
  sawtooth, variable-width pulse, and 23-bit LFSR noise waveforms; 16-step
  ADSR envelopes; switchable low-pass/band-pass/high-pass resonant state
  variable filter with per-voice routing; 4-bit master volume via `$D418`.
- **YM2612 + PSG:** six 4-operator FM channels with the eight YM2612 algorithm
  layouts, operator multipliers, first-order detune, and operator-1
  self-feedback; per-operator four-stage envelopes (attack, first decay,
  second decay/sustain, release) with total level, sustain level, key scaling
  and 10-bit (0.09375 dB) attenuation through `$30-$8F`; 7-bit triangle LFO
  with eight rates, per-channel AM/PM sensitivity and per-operator AM enable
  (`$22`, `$B4-$B6`, `$60`); Timer A (10-bit, 18.77 us steps) and Timer B
  (8-bit, 300.34 us steps) with load, enable and flag-reset control, status
  flags, optional IRQ callback, and CSM key-on for channel 3 (`$24-$27`);
  channel-3 per-operator frequency mode (`$A8-$AE`, `$27`); register writes
  through four ports (part I/II address and shared data) plus key-on/off
  (`$28`); paired SN76489 PSG with three tone channels and noise; 9-bit
  output quantisation. Runs three cores (30 channels).
- **YM2151:** eight 4-operator FM channels per core with the same eight
  algorithm layouts, feedback, L/R output enables, and the KC/KF note pitch
  system; per-operator four-stage envelopes with D1R, D2R, D1L sustain level,
  RR, key scaling and 10-bit attenuation (`$80-$FF`); DT1 fine detune, DT2
  coarse detune and total level; global LFO with 8-bit LFRQ rate, 7-bit
  PMD/AMD depth, sawtooth, square, triangle and noise waveforms, and
  per-channel PMS/AMS (`$18-$1B`, `$38`, `$A0`); Timer A (10-bit, 64-clock
  steps) and Timer B (8-bit, 1024-clock steps) with load, IRQ enable and flag
  reset bits, status flags, optional IRQ callback and CSM key-on of all
  channels (`$10-$14`); 10-bit output quantisation. Runs two cores (16
  channels).

## Pool and studio routing

Tracks map by patch kind:

- Noise-family patches (snare, hat, clap, shaker, rim, FX) use the noise
  generator. On YM2612 they use the paired SN76489 noise channel; on YM2151
  they use inharmonic FM percussion patches.
- Kicks use a tonal channel with a short pitch sweep and fast decay. On YM2612
  they use an FM channel.
- Bass, pad, strings, organ, and ensemble patches prefer low/triangle/wave
  voices where the chip has them.
- All other patches use tone, wave, pulse, saw, or FM channels with a waveform
  and envelope chosen by patch kind.

When all channels of a kind are busy, the slot with the earliest note-off is
stolen. The SID and FM cores use their own envelope generators; the PSG-family
cores schedule stepped software volume envelopes and writes through the same
scheduler. The FM patches in `public/retro-chips.js` define per-operator
envelopes, multipliers, detune and optional LFO settings. The core converts
these pitches, volumes and envelope times into the chip's own registers and
uses the hardware LFO and envelope generators, so vibrato and tremolo come
from the LFO registers rather than a separate oscillator. Pitch, volume, pan
(where the chip supports it), and note duration drive the cores.

Both FM cores accept register-level writes (`write`/`writeRegister`) and report
timer status with `read`/`readStatus`. An optional callback can be attached
with `setIRQHandler(handler)`; it receives the two timer flag bits when an
enabled timer overflows.

Custom user samples are not loaded into these chips. They keep their normal
browser audio-buffer playback path, matching the Game Boy and NES options. If
a chip module is missing or cannot start, playback falls back to the
procedural patch bank and the status LED reports `<CHIP> · FALLBACK` (for
example `SN76489 · FALLBACK` or `YM2612 · FALLBACK`). Reset clears the cores,
events, and pending worklet queue, and reports `<CHIP> · RESET`.

The SYSTEM selector also includes the SNES S-DSP (`SPC700_BUILD.md`), Game Boy
DMG (`GB_APU.md`), and NES 2A03 (`NES_APU.md`) options. The catalog exposes the
same ten systems. System links from the storefront use `/studio/?system=<id>`;
the studio maps catalog aliases such as `gameboy_lr35902` to its internal
`gb_dmg` id.

## Not modeled

These are focused music-playback models, not cycle-accurate emulators of the
complete chips. They do not model:

- bus timing, I/O ports, CPU interaction, DMA, or interrupt behavior;
- exact analog output stages, component tolerances, or speaker response;
- SID combined-waveform quirks, sync/ring modulation, or 8580 filter
  differences;
- YM2612 PCM/DAC playback on channel 6, SSG-EG envelope shapes, DAC ladder
  distortion, the busy flag, or exact operator pipeline timing;
- exact YM2612/YM2151 detune tables and LFO step curves (the models use the
  documented clock ratios, rate rules, timer periods and sensitivity ranges,
  with compact approximations for detune and LFO steps);
- YM2151 noise-register output and the exact pseudo-random LFO noise sequence
  (the model uses its own deterministic 15-bit LFSR for that waveform);
- FM timer interrupts are delivered through the optional callback and status
  flags only; the studio does not wire timer interrupts to a CPU;
- POKEY 16-bit joined channels, 9-bit baud-mode details, or two-tone mode;
- HuC6280 direct D/A mode and exact shared waveform-RAM behavior;
- expansion audio, ROM playback, or copyrighted sound data.

The systems still play only original procedural patches generated by the
workstation. The chip models shape those patches through their own synthesis
hardware and output filters.
