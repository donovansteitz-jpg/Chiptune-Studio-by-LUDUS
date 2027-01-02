# Ghettochip Studio

A browser chiptune workstation: a storefront that shows every system and sound
pack, a full sequencer in `public/studio/`, and a KaiOS-style pocket edition.
There are no accounts and no payments. Everything is unlocked for everyone.

## Run & Operate

```bash
pnpm install                 # requires pnpm 10 (pinned in package.json)
cp .env.example .env         # set DATABASE_URL and CORS_ORIGIN
pnpm --filter @workspace/api-server run dev        # API on PORT (default 8080)
pnpm --filter @workspace/ghettochip-studio run dev # storefront on PORT (default 3000)
pnpm run test:fm             # FM engine + MIDI export suites (plain Node)
pnpm run test:browser        # real Chromium studio smoke test (needs Playwright)
pnpm run profile:fm          # FM engine and offline render CPU timings
pnpm run typecheck           # all packages
pnpm run build               # typecheck + build every package
pnpm run db:push             # apply schema changes to DATABASE_URL
pnpm --filter @workspace/api-spec run codegen      # regenerate clients from the OpenAPI spec
```

## Deploy

- **Storefront**: `pnpm --filter @workspace/ghettochip-studio run build` writes
  `artifacts/ghettochip-studio/dist/public`. Host that folder on any static host.
  `firebase.json` is wired for Firebase Hosting and rewrites `/beat/**` to the
  studio document so share links resolve. Deploy with
  `npx firebase-tools deploy --only hosting --project chiptune-studio` after
  `firebase login` or with `FIREBASE_TOKEN` set. ChromeOS users install the
  hosted `/studio/` page as an offline Chrome web app.
- **API**: `render.yaml` builds and runs `artifacts/api-server`. Set
  `DATABASE_URL` and `CORS_ORIGIN` in the host panel. `GET /api/health` is the
  readiness probe.
- When the storefront and the API have different origins, set
  `VITE_API_BASE_URL` for the React pages and the
  `<meta name="ghettochip-api-base">` value in
  `public/studio/index.html` for the workstation.

## Stack

- pnpm workspaces, Node 24, TypeScript 5.9
- Storefront: React 19, Vite, Tailwind 4, wouter, TanStack Query
- API: Express 5, Drizzle ORM on PostgreSQL, pino
- Contracts: OpenAPI (`lib/api-spec/openapi.yaml`) → Orval clients
  (`lib/api-client-react`, `lib/api-zod`)
- Studio: a standalone document plus AudioWorklet/WASM modules in
  `artifacts/ghettochip-studio/public/`

## Where things live

- `artifacts/ghettochip-studio/src/pages` — storefront routes
- `artifacts/ghettochip-studio/public/studio/index.html` — the workstation
- `artifacts/api-server/src/routes` — health, catalog, share links
- `artifacts/api-server/src/lib/dlc-catalog.ts` — the one catalog source
- `lib/db/src/schema` — tables: `published_beats` (and the legacy
  `dlc_entitlements` table, kept so old rows are not dropped)

## Testing

- `node artifacts/ghettochip-studio/tests/fm-engine.test.cjs` — 116 engine
  checks, including golden render fingerprints (`tests/golden-fm.json`).
- `node artifacts/ghettochip-studio/tests/midi-export.test.cjs` — MIDI export
  checks.
- `node artifacts/ghettochip-studio/tests/studio-browser.test.cjs` — real
  Chromium smoke test over `public/`. CI installs Playwright and Chromium in
  `.github/workflows/test-fm-engine.yml`.
- `node artifacts/ghettochip-studio/tests/profile-fm.cjs` — CPU timings.

## Architecture decisions

- No identity anywhere. The catalog marks every system `baseIncluded` and every
  pack free, so no entitlement check is needed to open a sound.
- A published beat returns a one-time manage token. The browser keeps it in
  `localStorage`; only its SHA-256 hash is stored next to the beat. Deleting a
  link needs that token, which replaces the login-based ownership check.
- Publishing needs no account, so it is limited per client address (20 new links
  per hour) and per project size (8 MB).
- Published beats store the whole studio project as JSON. Remix lineage is a
  self-reference on `source_slug`; the public endpoint walks up to six ancestors.
- The studio is a plain HTML page served from `public/`, so share links render it
  directly instead of booting the React bundle.

## Product

- Storefront: landing page, catalog with search, KaiOS pocket edition, chip
  tuning explainer.
- Workstation: sixteen chip backends (SNES S-DSP, NES 2A03, Game Boy DMG,
  Genesis YM2612 + PSG, Master System SN76489, PC Engine HuC6280, C64 SID,
  Atari POKEY, MSX / ZX AY-3-8910, Arcade YM2151, Game Gear SN76489, Neo Geo
  Pocket Color T6W28, WonderSwan ASWAN, Atari Lynx Mikey, Famicom VRC6,
  Atari 2600 TIA), every system module and sound pack, FM Lab
  instrument editor with signature preset packs and single-instrument
  import/export, YM2612 DAC sample and drum playback, per-track FM timer/CSM
  effects, live Web MIDI input with MIDI learn and take recording, FM automation
  lanes, Sample Lab (YM2612 DAC pitch tracking, loops, trim, normalize), FM Lab
  undo/redo, solo/mute, live waveform, draggable envelopes, typed values,
  personal patch bank and share links, MIDI expression playback and export,
  VGM export with DAC/PCM blocks, loop points and GD3 tags, offline WAV export,
  publish and remix share links.
- Pocket edition: 16-step pattern, D-pad and keypad control.

## Gotchas

- `pnpm-lock.yaml` is generated with pnpm 10. A mismatch fails
  `--frozen-lockfile` in CI.
- Without `DATABASE_URL` the API starts but the health check returns 503 and
  share links fail. The catalog still works.
- `POST /api/beats` accepts projects up to 8 MB. Imported audio is stored only
  when the producer ticks the consent box in the publish dialog.
- The S-DSP WebAssembly module ships as a binary. See `SPC700_BUILD.md` and
  `THIRD_PARTY_NOTICES.md` before you redistribute it.
