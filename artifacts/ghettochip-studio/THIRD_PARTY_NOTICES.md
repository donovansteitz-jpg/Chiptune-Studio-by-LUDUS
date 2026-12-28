# Third-party notices

## snes-spc-arm / snes_spc

This project ships a separately compiled WebAssembly build of the standalone
`SPC_DSP` from `snes_spc 0.9.0`.

- Upstream: <https://github.com/nathancassano/snes-spc-arm>
- Component: standalone `SPC_DSP` from `snes_spc 0.9.0`
- License: GNU Lesser General Public License (LGPL)
- Integration: separately compiled WebAssembly module, loaded at runtime

The generated browser artifacts are `public/wasm/spc-dsp.js` and
`public/wasm/spc-dsp.wasm`. The full upstream license text is kept at
`public/licenses/snes-spc-arm-license.txt`.

**This repository snapshot does not include the upstream C source tree or the
Emscripten build script.** The documentation in `SPC700_BUILD.md` describes the
build layout. Before you redistribute the compiled module, provide the matching
LGPL source and build script as the license requires, or replace the module with
your own build. A link to the upstream project is not a substitute for the
source at the version you ship.

## Game Boy DMG APU

`public/gameboy-apu.js` is an original, register-level DMG APU emulator
written for this project. It does not copy third-party emulator code. Hardware
register and clock behavior follows the public GBdev Pan Docs documentation.
See `GB_APU.md` for the emulation scope.

## NES 2A03 APU

`public/nes-apu.js` is an original, register-level NTSC 2A03 APU emulator
written for this project. It does not copy third-party emulator code.
Hardware register, frame-counter, and mixer behavior follows the public
NESdev Wiki documentation. The DMC kick sample is generated procedurally at
run time from a mathematical model. See `NES_APU.md` for the emulation scope.

## Extra retro chip models

`public/retro-chips.js` contains original SN76489, AY-3-8910, POKEY, HuC6280,
SID 6581, YM2612-style, and YM2151-style audio models written for this project.
They do not copy third-party emulator code, ROM data, or commercial sound
samples. Register and clock behavior follows public hardware documentation;
the FM chips use an original four-operator engine with the standard algorithm
layouts, lookup-table sine and envelope math, per-operator envelopes, LFO
registers, timers, DAC output and ladder offset. The FM Lab, signature presets,
procedural YM2612 drum samples, `.fmjson`/`.tfi` instrument files, live Web
MIDI and MIDI learn, sample workstation, automation lanes, offline WAV renderer,
VGM writer and MIDI export module (`public/midi-export.js`) are original code
written for this project; the TFI, VGM and Standard MIDI File layouts follow
their public format specifications, and the DAC drum samples are generated
mathematically at run time. The golden fingerprint file in `tests/` stores
numbers from this project's own renderer, not recordings or third-party data. See `RETRO_CHIPS.md` for the emulation
scope.

The workstation does not bundle game ROMs, BRR dumps, soundtrack data, or
commercial game samples.
