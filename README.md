# Chiptune Studio by LUDUS

Chiptune Studio is a browser chiptune workstation and desktop app. It has
sixteen chip systems, a step sequencer, an FM instrument editor, a sample lab, MIDI
input and output support, and song export to VGM, WAV and MIDI. It needs no
account and no sign-in.

## Quick start

```bash
pnpm install
cp .env.example .env                              # optional for local publish links
pnpm --filter @workspace/ghettochip-studio run dev
```

Open the studio at `/studio/`. The storefront opens at `/`.

The static build writes `artifacts/ghettochip-studio/dist/public` and can be
hosted on any static host:

```bash
pnpm --filter @workspace/ghettochip-studio run build
```

To publish the web build to Firebase Hosting:

```bash
npx firebase-tools deploy --only hosting --project chiptune-studio
```

Run `npx firebase-tools login` first, or set `FIREBASE_TOKEN` from
`npx firebase-tools login:ci` for a machine without a browser. The publish API
is separate. See [replit.md](replit.md) for deploy notes.

## Tests

```bash
pnpm run test:fm          # FM engine checks
pnpm run test:midi        # MIDI export checks
pnpm run test:vgm         # independent VGM decoder checks
pnpm run test:systems     # golden WAV checks for all sixteen systems + VGM parity
pnpm run test:browser     # real browser smoke test (needs Playwright)
pnpm run profile:fm       # CPU timings for the FM cores and offline renderer
pnpm run typecheck
```

The browser smoke test runs on Chromium by default. Set `PLAYWRIGHT_BROWSER` to
`firefox` or `webkit` to test other engines. CI runs all three engines.

## Features

- Sixteen chip systems: SNES S-DSP, NES 2A03, Game Boy DMG, Genesis YM2612 +
  PSG, Master System SN76489, PC Engine HuC6280, C64 SID 6581, Atari POKEY,
  MSX / ZX AY-3-8910, Arcade YM2151, Game Gear SN76489, Neo Geo Pocket Color
  T6W28, WonderSwan ASWAN, Atari Lynx Mikey, Famicom VRC6 and Atari 2600 TIA.
- FM Lab with operator solo and mute, live waveform, draggable envelopes,
  typed values, undo and redo, loudness-matched A/B, an algorithm diagram,
  randomizer and morph, a patch bank, share links, and `.fmjson` / `.tfi`
  import and export.
- Live Web MIDI input with MIDI learn and take recording. MIDI output sends
  notes and clock (start, stop, 24 PPQN), and the studio can follow an external
  MIDI clock and transport. Browsers without Web MIDI show a clear message.
- Sample Lab for YM2612 DAC samples with pitch tracking, loop points, trim,
  normalize, gain and a waveform view.
- FM automation lanes for feedback, algorithm, LFO depth, OP1-OP4 levels,
  pitch, pan and timer effects per step, with a draggable curve view.
- VGM 1.71 export with YM2612 DAC/PCM data blocks, loop points and GD3 tags,
  plus gzipped `.vgz` export.
- Offline WAV export through the same chip cores used for playback on all
  sixteen systems, per-track WAV stems in one aligned ZIP, and MIDI export with mod
  wheel, sustain and pitch bend.
- Autosave to browser storage with a recovery banner after reload, portable
  patch bank export and import files, and an installable offline web app
  (manifest and service worker under `/studio/`).
- Publish and remix links. Published beats keep the whole project as JSON.

The full engine notes are in
[RETRO_CHIPS.md](artifacts/ghettochip-studio/RETRO_CHIPS.md),
[NES_APU.md](artifacts/ghettochip-studio/NES_APU.md),
[GB_APU.md](artifacts/ghettochip-studio/GB_APU.md) and
[SPC700_BUILD.md](artifacts/ghettochip-studio/SPC700_BUILD.md).

## Clean-room policy

All chip models and patch recipes in this repository are original code. The
repository does not include third-party emulator source, game ROMs, dumps or
copyrighted sound data. The S-DSP WebAssembly module is the only third-party
binary; see
[THIRD_PARTY_NOTICES.md](artifacts/ghettochip-studio/THIRD_PARTY_NOTICES.md)
and [SPC700_BUILD.md](artifacts/ghettochip-studio/SPC700_BUILD.md) before you
redistribute it.

## Desktop app

The desktop shell lives in `artifacts/ghettochip-studio/desktop` and uses
Electron. Its version is **1.3.0**. Download installers from the
[latest GitHub release](https://github.com/donovansteitz-jpg/Chiptune-Studio-by-LUDUS/releases/latest).

Release files:

- Windows: `.exe` installer.
- Linux: `.AppImage` and `.deb`.
- macOS: unsigned `.zip` archives for Intel (x64) and Apple Silicon (arm64).
  Unzip the archive, drag the app to Applications, then right-click the app and
  choose Open on first launch.
- ChromeOS: install the offline web app from
  https://chiptune-studio.web.app/studio/ in Chrome. On Chromebooks with the
  Linux container, the `.deb` also works.
- `SHA256SUMS.txt`: SHA-256 fingerprints for every release file. Check a
  download with `sha256sum -c SHA256SUMS.txt` on Linux or `shasum -a 256 -c
  SHA256SUMS.txt` on macOS.

Release workflows run in `.github/workflows/release-desktop.yml`. They attach
checksums, cancel older workflow runs on the same branch, and smoke test the
Linux app before publishing. They also support optional signed and notarized
macOS DMG builds when Apple secrets are set.

### Code signing

Signed builds need paid certificates from Microsoft or Apple. The workflow can
sign builds when repository secrets are set; it skips signing when they are
missing. Details and secret names are in
[artifacts/ghettochip-studio/SIGNING.md](artifacts/ghettochip-studio/SIGNING.md).

Real macOS signing, notarization and DMG output also need a working
GitHub-hosted macOS runner. Start a manual workflow run with the `sign_macos`
input turned on after you add the Apple secrets. Until then, releases keep the
unsigned Linux-cross-built macOS zips.

## Docs

- [replit.md](replit.md): stack, run commands, architecture and deploy notes.
- [RETRO_CHIPS.md](artifacts/ghettochip-studio/RETRO_CHIPS.md): retro chip
  models, pool routing, exports, accuracy evidence and known gaps.
- [NES_APU.md](artifacts/ghettochip-studio/NES_APU.md),
  [GB_APU.md](artifacts/ghettochip-studio/GB_APU.md),
  [SPC700_BUILD.md](artifacts/ghettochip-studio/SPC700_BUILD.md): per-system
  details.
- [THIRD_PARTY_NOTICES.md](artifacts/ghettochip-studio/THIRD_PARTY_NOTICES.md):
  third-party notices.
