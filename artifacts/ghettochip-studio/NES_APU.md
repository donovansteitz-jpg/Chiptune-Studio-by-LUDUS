# NES 2A03 APU emulation

Chiptune Studio includes an original, register-level emulator for the NTSC
Ricoh 2A03 APU in `public/nes-apu.js`. It is loaded by
`public/studio/index.html` and selected in the studio toolbar with the
`SYSTEM` switcher (`NES · 2A03 APU`).

The implementation is original code written for this project. Register
behavior, timing, and mixer behavior follow the public NESdev Wiki hardware
reference. No third-party emulator source, NES ROM, or copyrighted sample
data is included.

## Emulated hardware

- **Clocks:** 1,789,773 Hz NTSC CPU clock. Pulse timers tick at the APU rate
  (CPU / 2), while triangle, noise, DMC, and the frame counter use CPU-cycle
  timing. Output is box-filtered to 44,100 Hz stereo and resampled to the
  browser audio rate by the shared `spc-pcm-output` worklet.
- **Registers:** `$4000`–`$4013`, `$4015` (status/enable), and `$4017` (frame
  counter), with real channel-enable, length-load, trigger, and status
  semantics.
- **Pulse 1 and 2:** four duty waveforms (12.5 / 25 / 50 / 75% high), 11-bit
  period (`CPU / (16 × (period + 1))`), length counter, envelope generator,
  and sweep units. Pulse 1 uses ones' complement negation and pulse 2 uses
  two's complement negation; target-period overflow (`> $7FF`) and periods
  below 8 mute the channel.
- **Triangle:** 32-step 4-bit sequence, 11-bit period (`CPU / (32 × (period +
  1))`), length counter, and linear counter. Halting freezes the current
  step and holds its DAC level, as on hardware.
- **Noise:** 15-bit LFSR with the NTSC period table (4–4068 CPU cycles),
  32767-step long mode and 93-step periodic mode, envelope, and length
  counter.
- **DMC:** 7-bit output counter with `$4011` direct load, 16 NTSC playback
  rates (4,181.7–33,143.9 Hz), sample buffer and shift register, `$C000`-
  relative sample address/length reloads, non-looping sample-end IRQ flag,
  looping, and the hardware output update rules (±2 per bit, clamped).
- **Frame counter:** 4-step mode (quarter-frame events at CPU cycles 7457,
  14913, 22371, and 29829; half-frame events at 14913 and 29829; IRQ at
  29828–29830) and 5-step mode (no IRQ), with delayed reset after `$4017`
  writes.
- **Mixer and filters:** nonlinear DAC curves for the pulse pair and the
  triangle/noise/DMC group, followed by the NES output stage: first-order
  90 Hz high-pass filter and first-order 14 kHz low-pass filter. The 2A03 is
  mono, so both output channels carry the same mix.

## Pool and studio routing

One 2A03 has five channels. To cover an 8-track project the studio runs a
pool of four independent 2A03 cores (20 hardware channels: 8 pulse, 4
triangle, 4 noise, 4 DMC) and sums their mono outputs. Tracks map by patch
kind: kicks use a procedurally generated, original DPCM kick sample in the
DMC channel; bass, organ, strings, pad, and ensemble sounds use the triangle
channel; snare, hat, clap, shaker, rim, and FX patches use the noise channel;
all other patches use pulse 1/2 with a duty cycle chosen from the patch kind.
When all channels of a kind are busy, the slot with the earliest note-off is
stolen. Volume, pitch, and note duration are written through the APU
registers; pulse and noise levels use stepped software volume envelopes
through real register writes.

With the NES system selected, built-in tracks are rendered by these hardware
registers at a 1.79 MHz-to-44.1 kHz pipeline, and the studio header shows
`1.79MHZ → 2A03 APU · 5 CH`. Custom user samples keep their normal browser
audio-buffer playback path. If the emulator cannot start, playback falls back
to the procedural patch bank and the status LED reports `2A03 APU · FALLBACK`.

The Super Nintendo option in the switcher uses the existing WASM S-DSP path
(`SPC700_BUILD.md`). The Game Boy option uses the DMG APU core (`GB_APU.md`).
The other six chip systems use the original cores described in
`RETRO_CHIPS.md`.

## Offline WAV export

`NesApu.renderSongWav({ notes, seconds, master })` renders a song without a
browser audio context. It creates four `NesApu` cores and reuses the live
`NesApuPool` methods (`applyEvent`, `allocateChannel`, `programNote`), so the
same channel allocation, register writes, envelopes and mixer produce the
44.1 kHz, 16-bit stereo WAV that users hear during playback. The output length
is at least the requested seconds and can include a short release tail.

## Not modeled

The emulator focuses on register-level audio behavior used for music
playback. It does not model:

- CPU stalls or bus conflicts from DMC DMA or OAM DMA,
- the frame-counter IRQ line into a 6502 CPU (the flag is readable in
  `$4015`, but no CPU runs),
- `$4015` read open-bus bits or controller-port reads at `$4016`/`$4017`,
- analog component tolerances, amplifier/speaker response, or cartridge
  expansion audio (VRC6, MMC5, Sunsoft 5B, FDS, N163).

These omissions do not add synthetic effects: the output is generated only
by the emulated channels, mixer, and filters.
