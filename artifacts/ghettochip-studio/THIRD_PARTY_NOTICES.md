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

The workstation does not bundle game ROMs, BRR dumps, soundtrack data, or
commercial game samples.
