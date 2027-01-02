# Game Boy DMG APU emulation

Chiptune Studio includes an original, register-level emulator for the
monochrome Game Boy (DMG-CPU) audio hardware in `public/gameboy-apu.js`.
It is loaded by `public/studio/index.html` and selected in the studio toolbar
with the `SYSTEM` switcher (`GAME BOY · DMG APU`).

The implementation is original code written for this project. Register
behavior and clock relationships follow the public GBdev Pan Docs hardware
reference. No third-party emulator source and no ROM or sound data are
included.

## Emulated hardware

- **Clocks:** 4,194,304 Hz CPU clock, 1,048,576 Hz APU tick (CPU / 4),
  512 Hz frame sequencer (2,048 APU ticks per step), 32,768 Hz PCM output
  (APU / 32 box-filtered), then resampled to the browser audio rate by the
  shared `spc-pcm-output` worklet.
- **Registers:** `NR10`–`NR52` at `0xFF10`–`0xFF26` with the DMG read masks,
  write-only length registers, power-on/off behavior, and 16-byte wave RAM at
  `0xFF30`–`0xFF3F`.
- **Pulse 1:** duty (12.5 / 25 / 50 / 75%), 11-bit period, length counter,
  volume envelope, and period sweep (including the sweep calculation overflow
  disable and the negate-mode clear quirk).
- **Pulse 2:** duty, period, length counter, and volume envelope.
- **Wave:** 32 four-bit samples fetched from wave RAM, 256 Hz timer ticked at
  twice the APU rate, 64-step sample position, volume shift (mute / 100 / 50 /
  25%), length counter. The first sample after a trigger is read from index 1,
  and wave RAM is not refilled on trigger.
- **Noise:** 15-bit LFSR with 7-bit (metallic) mode, 4-bit prescaler/clock
  shift table, 0x7FFF LFSR reset on trigger, output high while bit 0 is low,
  length counter, and volume envelope.
- **Frame sequencer:** 512 Hz, 8 steps: length at steps 0/2/4/6, sweep at
  steps 2/6, envelope at step 7.
- **Mixer and output:** 4-bit DACs converted to analog levels, `NR50` master
  volume (left/right 0–7), `NR51` per-channel stereo routing, DAC-off
  silence, and the DMG output high-pass filter (charge factor
  0.999958^(4,194,304 / sample rate)).

## Pool and studio routing

One Game Boy has four channels. To cover an 8-track project the studio runs a
pool of four independent DMG APU cores (16 hardware channels: 8 pulse, 4 wave,
4 noise) and sums their outputs. Tracks are assigned to hardware channels by
patch kind: kick and pulse-family patches use the pulse channels (a kick uses
pulse 1 with the hardware sweep register), wave-family patches use the wave
channel, and noise-family patches use the noise channel. When all channels of
a kind are busy, the slot with the earliest note-off is stolen. Track volume,
pan, pitch, and duration are written through the APU registers.

With the Game Boy system selected, built-in tracks are rendered by these
hardware registers at a 4.19 MHz-to-32 kHz pipeline, and the studio header
shows `4.19MHZ → DMG APU · 4 CH`. Custom user samples are not loaded into the
DMG APU (it has no sample channel); they keep their normal browser audio-buffer
playback path. If the emulator cannot start, playback falls back to the
procedural patch bank and the status LED reports `DMG APU · FALLBACK`.

The Super Nintendo option in the same switcher uses the existing WASM S-DSP
path (`SPC700_BUILD.md`). The NES option uses the original 2A03 APU core
described in `NES_APU.md`. The other six chip systems use the original cores
described in `RETRO_CHIPS.md`.

## Offline WAV export

`GameBoyApu.renderSongWav({ notes, seconds, master })` renders a song without
a browser audio context. It creates four `GbApu` cores and reuses the live
`GbApuPool` methods (`applyEvent`, `allocateChannel`, `programNote`), so the
same channel allocation, register writes, envelopes, sweep, wave RAM and mixer
produce the 44.1 kHz, 16-bit stereo WAV that users hear during playback. The
output length is at least the requested seconds and can include a short
release tail.

## Not modeled

The emulator focuses on the audio register behavior used for music playback.
It does not model:

- the NR52 power glitch / "zombie" envelope mode or length-counter edge
  corruption,
- DIV-APU frame-sequencer alignment or obscure wave RAM retrigger corruption,
- the analog output amplifier and speaker frequency response,
- link-cable / multi-console sync or hardware serial details.

These omissions do not add synthetic effects: the output is still generated
only by the emulated channels, mixer, and filter.
