# Extra retro chip models

Chiptune Studio includes thirteen additional chip backends in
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
| `GAME GEAR · SN76489 STEREO` | `gamegear_sn76489` | 4 × 4 (3 tone + noise) |
| `NEO GEO POCKET COLOR · T6W28` | `ngpc_t6w28` | 4 × 4 (3 tone + noise) |
| `WONDERSWAN / COLOR · ASWAN` | `wonderswan_wsc` | 4 × 4 (3 wave + noise) |
| `ATARI LYNX · MIKEY` | `lynx_mikey` | 4 × 4 |
| `FAMICOM · VRC6` | `famicom_vrc6` | 4 × 3 (2 pulse + sawtooth) |
| `ATARI 2600 · TIA` | `atari_tia` | 4 × 2 |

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
  layouts, operator multipliers, a fixed-table key-code detune table, DT2
  coarse detune and operator-1 self-feedback; per-operator four-stage
  envelopes (attack, first decay, second decay/sustain, release) using lookup
  tables, with total level, sustain level, key scaling, SSG-EG envelope shapes
  (`$90`) and 10-bit (0.09375 dB) attenuation through `$30-$8F`; 7-bit LFO
  with eight rates, the stepped 32-step PM tables, triangle AM, per-channel
  AM/PM sensitivity and per-operator AM enable (`$22`, `$B4-$B6`, `$40`/`$60`);
  Timer A (10-bit, 18.77 us steps) and Timer B (8-bit, 300.34 us steps) with
  load, enable and flag-reset control, status flags, optional IRQ callback,
  and CSM key-on for channel 3 (`$24-$27`); channel-3 per-operator frequency
  mode (`$A8-$AE`, `$27`); channel 6 as an 8-bit PCM/DAC output (`$2A`, `$2B`)
  with sample playback and the 9-bit DAC ladder offset; register writes
  through part I/II address and data ports plus key-on/off (`$28`); paired
  SN76489 PSG with three tone channels and noise; 9-bit output quantisation
  and one-sample operator pipeline delays tuned to the algorithm links. Runs
  three cores (30 channels).
- **YM2151:** eight 4-operator FM channels per core with the same eight
  algorithm layouts, feedback, L/R output enables, and the KC/KF note pitch
  system; per-operator four-stage envelopes with D1R, D2R, D1L sustain level,
  RR, key scaling and 10-bit attenuation (`$80-$FF`), all using fixed lookup
  tables for sine and envelope math; a key-code detune table, DT1 fine detune,
  DT2 coarse detune and total level; global LFO with 8-bit LFRQ rate, 7-bit
  PMD/AMD depth, sawtooth, square, triangle and noise waveforms, and
  per-channel PMS/AMS (`$18-$1B`, `$38`, `$A0`); Timer A (10-bit, 64-clock
  steps) and Timer B (8-bit, 1024-clock steps) with load, IRQ enable and flag
  reset bits, status flags, optional IRQ callback and CSM key-on of all
  channels (`$10-$14`); one-sample operator pipeline delays; 10-bit output
  quantisation. Runs two cores (16 channels).
- **Game Gear SN76489:** the SN76489 tone and noise generators with per-channel
  stereo pan. The real Game Gear wires the mono PSG to both speakers, so the
  pan is a studio stereo spread of the same four channels.
- **T6W28 (Neo Geo Pocket Color):** 3.072 MHz clock; three 10-bit square tone
  counters (clock / (32 × period), mapped from pitch); 15/16-bit LFSR noise at
  four shift rates; 16-step attenuation applied per output side, so each of the
  four channels has its own left/right balance.
- **ASWAN (WonderSwan / WonderSwan Color):** 3.072 MHz clock; four channels
  with 32-step four-bit waveforms (clock / (2048 − divisor)); 4-bit channel
  volume; per-channel stereo balance; 15-bit LFSR noise with the hardware tap
  set on channel 4.
- **Mikey (Atari Lynx):** four LFSR channels with 12-bit shift registers,
  hardware-selectable taps, prescalers from 1 to 64 microseconds, 8-bit backup
  dividers, rectangular or integrate output mode, and 7-bit volume with pan.
- **VRC6 (Famicom expansion):** 1.7897725 MHz clock; two pulse channels with
  1/16 to 8/16 duty (clock / (16 × (period + 1))); a sawtooth channel (clock /
  (14 × (period + 1))) with the hardware 14-step accumulator that adds 0 to 6
  times per step; 4-bit volume and a 12-bit tone period.
- **TIA (Atari 2600):** 3.579545 MHz / 114 audio clock; two channels, each with
  a 16-entry AUDC table of polynomial (4/5/9-bit LFSR), noise, and divider
  waveforms; 5-bit AUDf frequency divider; 4-bit volume; short low-pass
  output filter.

## Pool and studio routing

Tracks map by patch kind:

- Noise-family patches (snare, hat, clap, shaker, rim, FX) use the noise
  generator. On YM2612 they use the paired SN76489 noise channel; on YM2151
  they use inharmonic FM percussion patches.
- Kicks use a tonal channel with a short pitch sweep and fast decay. On YM2612
  the DAC (channel 6) plays a procedural kick, snare, or tom sample for those
  drum kinds when the channel is free, and custom user samples also play
  through the YM2612 DAC on Genesis instead of falling back to the browser
  buffer.
- Bass, pad, strings, organ, and ensemble patches prefer low/triangle/wave
  voices where the chip has them.
- All other patches use tone, wave, pulse, saw, or FM channels with a waveform
  and envelope chosen by patch kind.
- Per-track FM timer effects are available in the channel FX panel:
  `csm-snare` (YM2612 channel 3 CSM retrigger), `timer-arpeggio`,
  `stepped-vibrato`, and `sample-hold`. MIDI file mod wheel (CC1) scales the
  hardware LFO depth, sustain (CC64) extends note hold, and pitch bend shifts
  note pitch in cents on the FM cores.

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

Custom user samples use the normal browser audio-buffer playback path on most
systems, matching the Game Boy and NES options; on Genesis YM2612 they are
prepared (`fmPrepareDacSample`: trim, normalize, gain, loop points) and routed
through the DAC channel, with pitch tracking that scales the playback rate. If a chip module is missing or cannot start,
playback falls back to the procedural patch bank and the status LED reports
`<CHIP> · FALLBACK` (for example `SN76489 · FALLBACK` or `YM2612 · FALLBACK`).
Reset clears the cores, events, and pending worklet queue, and reports
`<CHIP> · RESET`.

The studio toolbar opens **FM LAB**, an instrument editor with per-operator
multiplier, detune, level, A/D/S/D2/R envelope, key scaling and SSG-EG
controls, plus algorithm, feedback, LFO and timer FX controls. Every operator
has solo and mute, a live waveform view, draggable envelope handles and typed
numeric entry (for example `250 ms`). A clickable algorithm diagram shows the
eight FM routings. Edits keep an undo/redo history, A/B compare matches the
loudness of both chips, and RANDOM / MORPH 50% help sound design. Users can
save patches to a personal bank, share a patch as a code or `?fmpatch=` link,
and drag in `.fmjson` or `.tfi` files for an instant preview. `FM_PRESETS`
ships sixteen original preset patches grouped into chip-tagged packs, and
single instruments still export as `.fmjson` or YM2612 `.tfi` files.

**Live Web MIDI** connects a keyboard or controller to FM Lab. Note input
auditions the current patch with mod wheel (CC1), sustain (CC64) and pitch bend
expression. RECORD TAKE writes played notes into the current pattern as MIDI
events with their expression. MIDI learn arms any operator or global control
and binds the next incoming CC; bindings are kept in `localStorage`. Live MIDI
also drives a MIDI output port: played and sequenced notes go out with drums
on channel 10 (MIDI channel 9) and melodic tracks on the other channels.
CLOCK OUT sends MIDI real-time start, stop and 24 PPQN clock messages while
the song plays. FOLLOW CLOCK reads incoming clock pulses to set the tempo and
follows incoming start, continue and stop messages. Browsers without Web MIDI
show `WEB MIDI NOT SUPPORTED HERE` and keep notes and exports working.

**Sample Lab** turns the YM2612 DAC into a small sample workstation. Load a
WAV, MP3, OGG, FLAC and other audio file through the file picker or by dropping
it on the window, then set pitch tracking (playback rate follows the note),
trim, loop points, normalize, gain and audible audition. The waveform view
shows trim and loop regions. Genesis playback and VGM export use the prepared
sample through the DAC.

**FM automation lanes** change feedback, algorithm, LFO depth, OP1 level,
OP2/OP3/OP4 levels, pitch, pan and timer FX per step. Open the lanes from a
track's `AUTO` button or the channel FX panel. Click a step to cycle its value,
right-click to clear it, or switch to the curve view to drag points on a graph.
The automation applies to live playback, step previews, project saves, WAV
exports, stems and VGM export.

The Settings panel exports the arrangement in four formats:

- **VGM 1.71** for Genesis YM2612 + SN76489 or Arcade YM2151. Genesis VGM files
  include FM and PSG register writes plus 44.1 kHz 8-bit mono DAC/PCM data
  blocks for drums and custom samples. Long samples are split into multiple
  32 KiB type-0 data blocks. The header can carry a loop point (inclusive
  block numbers, single-block loops allowed) and GD3 tags for title, author,
system and date. **VGZ** writes the same VGM stream compressed with gzip
  (`CompressionStream` in the browser).
- **WAV**: offline 16-bit stereo 44.1 kHz render of the whole song through the
  same chip cores used for playback. `RetroChips.renderSongWav` renders the
  thirteen retro systems, `NesApu.renderSongWav` uses the NES pool classes,
  `GameBoyApu.renderSongWav` uses the DMG pool classes, and
  `SnesOfflineWav.renderSongWav` drives the S-DSP WebAssembly core with the
  same BRR sample setup, voices, master volume and echo as live playback. The
  old lightweight voices stay only as a fallback when a core module fails to
  load.
- **WAV stems**: one aligned WAV per track, packed into a store-only ZIP file.
  Every stem uses the same start time and total length so it drops straight
  into a DAW.
- **MIDI** via `public/midi-export.js`: SMF format 1 with separate tracks,
  tempo map, program changes, pan/volume, per-note mod wheel (CC1), sustain
  (CC64) and pitch bend, with drums on channel 9.

**Autosave and recovery** stores the working project in browser
`localStorage` every two seconds and when the page is hidden or closed. After
a reload the studio shows a recovery banner with RESTORE and DISMISS actions.
Custom audio samples are not stored in the autosave. **Patch bank files** let
users export the FM user bank as JSON and import it on another device. The
studio is also an installable offline web app: `public/studio/manifest.webmanifest`
and `public/studio/sw.js` cache the page, chip modules and S-DSP files.

FM Lab and Sample Lab use focus-visible styles, readable `aria-label`s and
responsive layouts down to phone widths.
The SYSTEM selector also includes the SNES S-DSP (`SPC700_BUILD.md`), Game Boy
DMG (`GB_APU.md`), and NES 2A03 (`NES_APU.md`) options. The catalog exposes the
same sixteen systems. System links from the storefront use `/studio/?system=<id>`;
the studio maps catalog aliases such as `gameboy_lr35902` to its internal
`gb_dmg` id.

## Accuracy evidence and performance

`tests/fm-engine.test.cjs` covers register-level behavior, envelope timings,
LFO depth/rate ordering, timer and CSM paths, VGM output, WAV output and share
codes. It also compares four rendered FM fingerprints against
`tests/golden-fm.json` with a 3% tolerance so future changes cannot drift
silently. `tests/midi-export.test.cjs` checks the MIDI writer.
`tests/vgm-decode.test.cjs` decodes VGM files with an independent decoder and
checks headers, waits, loop points, GD3 tags and multi-block PCM data.
`tests/systems-wav.test.cjs` compares WAV renders from all sixteen systems
against `tests/golden-systems.json`, checks live-core versus WAV pitch and
loudness for the thirteen retro systems, and decodes exported Genesis and Arcade
VGM streams to confirm pitch and timing. `tests/studio-browser.test.cjs` runs
the studio in Chromium, Firefox and WebKit in CI (native form controls, FM
Lab, Sample Lab, automation, VGM/VGZ/WAV/MIDI downloads, stems, autosave,
patch bank files, keyboard focus and a 390 px mobile viewport).
`tests/profile-fm.cjs` prints CPU timings
for the FM cores and offline renderer; on the development container a
six-voice YM2612 second renders in about 110 ms (roughly 9× real time), the
DAC loop in about 15 ms, an eight-voice YM2151 second in about 100 ms, and a
two-second WAV render in about 80 ms. Timings vary with host load; these are
measurements of the offline renderer, not guarantees for every phone browser.

## Not modeled

These are focused music-playback models, not cycle-accurate emulators of the
complete chips. They do not model:

- bus timing, I/O ports, CPU interaction, DMA, or interrupt behavior;
- exact analog output stages, component tolerances, or speaker response;
- SID combined-waveform quirks, sync/ring modulation, or 8580 filter
  differences;
- the YM2612 busy flag, exact hardware sample-interrupt timing, or analog
  ladder curve beyond the 9-bit offset model (DAC samples stream at 44.1 kHz in
  VGM export and at the output rate in live playback);
- the complete per-register cycle timing of both FM chips (operator delays are
  one sample along the algorithm links, not a full cycle schedule);
- YM2151 noise-register output and the exact pseudo-random LFO noise sequence
  (the model uses its own deterministic 15-bit LFSR for that waveform);
- FM timer interrupts are delivered through the optional callback and status
  flags only; the studio does not wire timer interrupts to a CPU;
- multi-bank or multi-chip VGM files, or ROM sample banks: VGM export uses one
  chip core and simple start/end loop points;
- moving live synthesis and scheduling fully off the browser main thread for
  every system, or measured audio/UI smoothness on low-end phones (the pool
  renderers still schedule ahead from a timer on the main page thread);
- POKEY 16-bit joined channels, 9-bit baud-mode details, or two-tone mode;
- HuC6280 direct D/A mode and exact shared waveform-RAM behavior;
- Game Gear stereo pan is a software spread of the mono SN76489 output, not a
  hardware stereo stage;
- T6W28 register-write timing or the exact output-stage mixing of both sides;
- ASWAN wave-RAM writes during playback, 9-bit phase details, or CPU/DMA audio
  interaction;
- Mikey exact LFSR seeding and the real console's audio mixing circuit;
- VRC6 register-write timing, high-rate clock artifacts, or exact sawtooth
  DAC output beyond the 14-step, 0-6 add accumulator;
- TIA music-frame timing, exact AUDC phase alignment, or the analog output
  stage;
- expansion audio beyond the VRC6 core, ROM playback, or copyrighted sound data.

The systems still play only original procedural patches generated by the
workstation. The chip models shape those patches through their own synthesis
hardware and output filters.
