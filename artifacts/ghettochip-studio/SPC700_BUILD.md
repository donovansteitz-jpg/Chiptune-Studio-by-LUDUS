# SPC700 S-DSP build information

Chiptune Studio ships the `public/wasm/spc-dsp.js` and `public/wasm/spc-dsp.wasm`
browser module. It wraps the standalone `SPC_DSP` implementation from
`snes-spc-arm` / `snes_spc` 0.9.0.

## Scope of emulation

This is an S-DSP signal path: voices, BRR decoding, ADSR, pitch, mixing, echo,
and DSP RAM/register behavior come from the upstream implementation. It is
**not** a complete SPC700/SMP music emulator. The workstation does not run the
SPC700 CPU, timers, IPL boot ROM, or complete SPC music files. Browser
scheduling and the procedural patch bank supply the trigger events around the
S-DSP core.

The performance path runs across a pool of independent S-DSP instances; each
instance has its own 64 KB APU RAM and eight voices. Channels are assigned
round-robin to a chip/local voice pair, so simultaneous channels use separate
emulators. If one instance cannot initialize, the pool moves new events to a
healthy instance. The larger library and the DLC catalog use the same
deterministic patch recipes through browser audio buffers, which keeps long
decays without exhausting a finite RAM budget.

## Offline WAV renderer

`public/snes-offline-wav.js` drives the same `SpcDspRuntime` WebAssembly core
for WAV export. It runs two eight-voice buses to match the live pool, encodes
procedural patches and custom samples to BRR, installs them in APU RAM, and
writes the same voice registers, ADSR settings, master volume and echo as live
playback. Key-on and key-off bits are held for 2 ms so same-time notes start
together and later notes retrigger. The mixer output is resampled to 44.1 kHz
and written as 16-bit stereo WAV.

The S-DSP global register addresses were corrected to the hardware map:
`EFB $0D`, `PMON $1D`, `NON $2D`, `EON $3D`, `DIR $4D`, `ESA $5D`, `EDL $6D`,
`FLG $6C`. Older builds used addresses shifted by `$10`, which broke the
sample directory, echo, noise and pitch-modulation setup.

## Source availability

The compiled module in this repository has **no accompanying source tree**. The
upstream `snes_spc` sources, the C ABI wrapper and the Emscripten build script
(`build-spc-dsp-wasm.sh`) are not part of this snapshot.

To rebuild the module:

1. Get the upstream `SPC_DSP` sources from
   <https://github.com/nathancassano/snes-spc-arm> at the version you ship.
2. Add the project C ABI wrapper that exposes the DSP calls used by
   `spc-audio-worklet.js`.
3. Build with Emscripten (`em++`) and copy `spc-dsp.js` and `spc-dsp.wasm` into
   `public/wasm/`.

See `THIRD_PARTY_NOTICES.md` and `public/licenses/snes-spc-arm-license.txt` for
the LGPL terms that apply to a redistribution.

## Asset policy

The workstation only generates procedural BRR patches or encodes audio the user
selects. The encoder uses the available 64 KB APU RAM and reports when an import
is too long for the remaining memory; it never silently truncates an import. It
does not bundle game ROMs, BRR dumps, soundtrack data, or other commercial game
audio.
