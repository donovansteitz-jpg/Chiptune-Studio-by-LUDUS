// Real-browser smoke test for the studio.
// Run: node tests/studio-browser.test.cjs
// Needs Playwright (npm install playwright). Set PLAYWRIGHT_BROWSER to
// chromium (default), firefox, or webkit. Set PW_CHROMIUM_EXECUTABLE to use
// an existing Chromium binary, or STUDIO_STATIC_ROOT to serve another folder.
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const zlib = require('zlib');

const BROWSER_NAME = (process.env.PLAYWRIGHT_BROWSER || 'chromium').toLowerCase();
let engines;
try {
  engines = require('playwright');
} catch (_error) {
  try {
    engines = require('playwright-core');
  } catch (_error2) {
    console.error('studio-browser: install Playwright first (npm install playwright).');
    process.exit(2);
  }
}
const engine = engines[BROWSER_NAME];
if (!engine || typeof engine.launch !== 'function') {
  console.error(`studio-browser: unknown PLAYWRIGHT_BROWSER "${BROWSER_NAME}" (use chromium, firefox, or webkit).`);
  process.exit(2);
}
// The deterministic fake MIDI input only runs in Chromium. Firefox and WebKit
// do not expose Web MIDI, so the MIDI checks are skipped there.
const USE_FAKE_MIDI = BROWSER_NAME === 'chromium';

const STATIC_ROOT = path.resolve(
  process.env.STUDIO_STATIC_ROOT || path.join(__dirname, '..', 'public'),
);
const GOLDEN = JSON.parse(fs.readFileSync(path.join(__dirname, 'golden-systems.json'), 'utf8'));
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
};

function startServer() {
  const server = http.createServer((req, res) => {
    try {
      const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
      let rel = urlPath.replace(/^\/+/, '');
      if (!rel || rel.endsWith('/')) rel += 'index.html';
      const file = path.resolve(STATIC_ROOT, rel);
      if (!file.startsWith(STATIC_ROOT + path.sep) && file !== STATIC_ROOT) {
        res.writeHead(403).end('forbidden');
        return;
      }
      if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
        res.writeHead(404).end('not found');
        return;
      }
      res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
      fs.createReadStream(file).pipe(res);
    } catch (error) {
      res.writeHead(500).end(String(error.message || error));
    }
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

function makeWav(freq, seconds, rate = 8000) {
  const n = Math.round(rate * seconds);
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + n * 2, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i += 1) {
    buf.writeInt16LE(Math.round(Math.sin((2 * Math.PI * freq * i) / rate) * 15000), 44 + i * 2);
  }
  return buf;
}

function parseVgm(buf) {
  const text = (offset, len) => buf.subarray(offset, offset + len).toString('latin1');
  const gd3Rel = buf.readUInt32LE(0x14);
  const gd3Start = gd3Rel ? gd3Rel + 0x14 : 0;
  let gd3 = null;
  if (gd3Start) {
    let p = gd3Start + 12;
    const readStr = () => {
      const codes = [];
      while (p + 1 < buf.length) {
        const c = buf.readUInt16LE(p);
        p += 2;
        if (c === 0) break;
        codes.push(c);
      }
      return String.fromCharCode(...codes);
    };
    const title = readStr();
    readStr();
    readStr();
    readStr();
    readStr();
    readStr();
    const author = readStr();
    gd3 = { title, author };
  }
  let hasDataBlock = false;
  let hasDacSeek = false;
  let hasDacEnable = false;
  let i = 0x100;
  while (i < buf.length) {
    const c = buf[i];
    if (c === 0x67) {
      if (buf[i + 1] === 0x66 && buf[i + 2] === 0x00) hasDataBlock = true;
      i += 7 + buf.readUInt32LE(i + 3);
      continue;
    }
    if (c === 0xe0) { hasDacSeek = true; i += 5; continue; }
    if (c >= 0x80 && c <= 0x8f) { i += 1; continue; }
    if (c === 0x52) { if (buf[i + 1] === 0x2b && buf[i + 2] === 0x80) hasDacEnable = true; i += 3; continue; }
    if (c === 0x53 || c === 0x54) { i += 3; continue; }
    if (c === 0x50) { i += 2; continue; }
    if (c === 0x61) { i += 3; continue; }
    if (c === 0x62 || c === 0x63) { i += 1; continue; }
    i += 1;
  }
  return {
    magic: text(0, 4),
    totalSamples: buf.readUInt32LE(0x18),
    loopOffset: buf.readUInt32LE(0x1c),
    loopSamples: buf.readUInt32LE(0x20),
    gd3,
    hasDataBlock,
    hasDacSeek,
    hasDacEnable,
  };
}

function parseStoredZip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('ZIP has no end-of-central-directory record');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const entries = [];
  for (let n = 0; n < count; n += 1) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('Bad ZIP central header');
    const method = buf.readUInt16LE(p + 10);
    const size = buf.readUInt32LE(p + 20);
    const nameLength = buf.readUInt16LE(p + 28);
    const extraLength = buf.readUInt16LE(p + 30);
    const commentLength = buf.readUInt16LE(p + 32);
    const localOffset = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLength).toString('utf8');
    if (buf.readUInt32LE(localOffset) !== 0x04034b50) throw new Error('Bad ZIP local header');
    const localNameLength = buf.readUInt16LE(localOffset + 26);
    const localExtraLength = buf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    entries.push({ name, method, data: buf.subarray(dataStart, dataStart + size) });
    p += 46 + nameLength + extraLength + commentLength;
  }
  return { entries };
}

function compareGoldenFingerprint(got, want) {
  if (!want) return ['missing golden entry'];
  const diffs = [];
  if (got.sampleRate !== want.sampleRate) diffs.push('sampleRate');
  if (got.channels !== want.channels) diffs.push('channels');
  if (got.bits !== want.bits) diffs.push('bits');
  const checkValue = (name, value, target, tolerance) => {
    if (Math.abs(value - target) > Math.max(1e-4, Math.abs(target) * tolerance)) diffs.push(name);
  };
  checkValue('seconds', got.seconds, want.seconds, 0.01);
  checkValue('peak', got.peak, want.peak, 0.06);
  checkValue('rms', got.rms, want.rms, 0.06);
  checkValue('zeroCrossRate', got.zeroCrossRate, want.zeroCrossRate, 0.08);
  got.bands.forEach((value, index) => checkValue('band' + index, value, want.bands[index], 0.12));
  return diffs;
}

async function run() {
  if (!fs.existsSync(path.join(STATIC_ROOT, 'studio/index.html'))) {
    throw new Error(`studio/index.html not found under ${STATIC_ROOT}`);
  }
  const server = await startServer();
  const base = `http://127.0.0.1:${server.address().port}`;
  const launchOptions = { headless: true };
  if (BROWSER_NAME === 'chromium') {
    launchOptions.args = ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--autoplay-policy=no-user-gesture-required'];
    if (process.env.PW_CHROMIUM_EXECUTABLE) {
      launchOptions.executablePath = process.env.PW_CHROMIUM_EXECUTABLE;
    }
  } else if (BROWSER_NAME === 'firefox') {
    launchOptions.firefoxUserPrefs = {
      'media.autoplay.default': 0,
      'media.autoplay.blocking_policy': 0,
      'media.autoplay.block-webaudio': false,
    };
  }
  const browser = await engine.launch(launchOptions);
  console.log(`studio-browser: testing with ${BROWSER_NAME}`);
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  if (USE_FAKE_MIDI) {
    await context.addInitScript(() => {
      const fakeInput = {
        id: 'fake-in-1', name: 'Fake Keys', manufacturer: 'Test', state: 'connected', onmidimessage: null,
      };
      const inputs = new Map([['fake-in-1', fakeInput]]);
      const fakeOutput = {
        id: 'fake-out-1', name: 'Fake Synth', manufacturer: 'Test', state: 'connected', sent: [],
        send(data, timestamp) { this.sent.push({ data: Array.from(data), ts: timestamp ?? null }); },
      };
      const outputs = new Map([['fake-out-1', fakeOutput]]);
      window.__fakeMidi = { input: fakeInput, output: fakeOutput };
      try {
        Object.defineProperty(navigator, 'requestMIDIAccess', {
          configurable: true,
          value: async () => ({ inputs, outputs, onstatechange: null }),
        });
      } catch (_error) {
        navigator.requestMIDIAccess = async () => ({ inputs, outputs, onstatechange: null });
      }
    });
  }
  const errors = [];
  const attach = (page, label) => {
    page.on('pageerror', (error) => errors.push(`${label} pageerror: ${error.message}`));
    page.on('console', (message) => {
      if (message.type() !== 'error') return;
      const text = message.text();
      if (text.includes('404') || text.includes('Failed to load resource') || text.includes('net::ERR')) return;
      errors.push(`${label} console: ${text}`);
    });
  };
  const checks = [];
  const check = (name, condition) => {
    checks.push({ name, ok: !!condition });
    console.log(`${condition ? 'ok' : 'not ok'} - ${name}`);
    if (!condition) throw new Error(`FAILED: ${name}`);
  };
  const wavPath = path.join(os.tmpdir(), `ghettochip-browser-${process.pid}.wav`);
  const bankPath = path.join(os.tmpdir(), `ghettochip-bank-${process.pid}.json`);
  fs.writeFileSync(wavPath, makeWav(330, 0.25));

  try {
    const page = await context.newPage();
    attach(page, 'desktop');
    await page.goto(`${base}/studio/`, { waitUntil: 'load', timeout: 30000 });
    await page.waitForSelector('#btn-fm-lab');
    const boot = await page.evaluate(() => ({
      retro: typeof window.RetroChips?.exportVgm,
      wav: typeof window.RetroChips?.renderSongWav,
      dac: typeof window.RetroChips?.fmPrepareDacSample,
      midi: typeof window.GhettochipMidiExport?.buildMidiFile,
      presets: window.RetroChips?.FM_PRESETS?.length || 0,
      tracks: state.tracks.length,
    }));
    check('page boots with all modules', boot.retro === 'function' && boot.wav === 'function' && boot.dac === 'function' && boot.midi === 'function' && boot.presets >= 16 && boot.tracks >= 8);

    const pwa = await page.evaluate(async () => {
      const link = document.querySelector('link[rel="manifest"]');
      const manifest = link ? await (await fetch(link.href)).json() : {};
      let scope = '';
      let entries = 0;
      if ('serviceWorker' in navigator) {
        const registration = await Promise.race([
          navigator.serviceWorker.ready,
          new Promise((_, reject) => setTimeout(() => reject(new Error('service worker timeout')), 10000)),
        ]);
        scope = registration.scope;
        if (window.caches) {
          const cache = await caches.open('chiptune-studio-shell-v2');
          entries = (await cache.keys()).length;
        }
      }
      return {
        name: manifest.name || '', display: manifest.display || '',
        icons: manifest.icons?.length || 0, scope, entries,
      };
    });
    check('PWA manifest, install icons and offline cache are active',
      /Chiptune Studio/i.test(pwa.name) && pwa.display === 'standalone' && pwa.icons >= 2 &&
      pwa.scope.endsWith('/studio/') && pwa.entries >= 10);

    // ---------- FM Lab with native inputs ----------
    await page.click('#btn-fm-lab');
    await page.waitForSelector('#fm-lab-modal.open');
    const unsupported = await page.evaluate(() => {
      const original = navigator.requestMIDIAccess;
      let hid = false;
      try {
        Object.defineProperty(navigator, 'requestMIDIAccess', { configurable: true, value: undefined });
        hid = true;
      } catch (_error) { /* ignore */ }
      fmLabSyncMidiAvailability();
      const result = {
        hid,
        disabled: document.getElementById('fm-lab-midi-enable').disabled,
        text: document.getElementById('fm-lab-midi-status').textContent,
      };
      try {
        Object.defineProperty(navigator, 'requestMIDIAccess', { configurable: true, value: original });
      } catch (_error) { /* ignore */ }
      fmLabSyncMidiAvailability();
      return result;
    });
    check('Web MIDI missing shows a clear message',
      !unsupported.hid || (unsupported.disabled && /WEB MIDI NOT SUPPORTED HERE/.test(unsupported.text)));
    const labCounts = await page.evaluate(() => ({
      ops: document.querySelectorAll('#fm-lab-ops .fm-lab-op').length,
      ranges: document.querySelectorAll('#fm-lab-ops input[type="range"]').length,
      nums: document.querySelectorAll('#fm-lab-ops input.fm-lab-num').length,
      algs: document.querySelectorAll('#fm-lab-alg-grid .fm-lab-alg-btn').length,
      learns: document.querySelectorAll('#fm-lab-modal .fm-lab-learn').length,
      labeledRanges: Array.from(document.querySelectorAll('#fm-lab-ops input[type="range"]')).filter((el) => el.getAttribute('aria-label')).length,
      labeledNums: Array.from(document.querySelectorAll('#fm-lab-ops input.fm-lab-num')).filter((el) => el.getAttribute('aria-label')).length,
      labeledAlgs: Array.from(document.querySelectorAll('#fm-lab-alg-grid .fm-lab-alg-btn')).filter((el) => el.getAttribute('aria-label')).length,
    }));
    check('FM Lab builds 4 operators / 40 sliders / 40 typed fields / 8 algorithm buttons',
      labCounts.ops === 4 && labCounts.ranges === 40 && labCounts.nums === 40 && labCounts.algs === 8);
    check('FM Lab controls carry readable labels',
      labCounts.labeledRanges === 40 && labCounts.labeledNums === 40 && labCounts.labeledAlgs === 8 && labCounts.learns >= 40);

    const initial = await page.evaluate(() => ({ mul: fmLab.patch.mul[0], attack: fmLab.patch.env[0].a }));
    await page.click('#fm-lab-alg-grid [data-alg="5"]');
    check('algorithm diagram click selects algorithm', await page.evaluate(() => fmLab.patch.alg === 5 && document.querySelector('#fm-lab-alg-grid .fm-lab-alg-btn.active')?.dataset.alg === '5'));
    const mulNum = page.locator('#fm-lab-ops .fm-lab-op[data-op="0"] .fm-lab-ctrl[data-field="mul"] input.fm-lab-num');
    await mulNum.fill('7');
    await mulNum.press('Enter');
    await page.waitForTimeout(50);
    check('typed numeric MUL entry applies', await page.evaluate(() => fmLab.patch.mul[0] === 7));
    const attackNum = page.locator('#fm-lab-ops .fm-lab-op[data-op="0"] .fm-lab-ctrl[data-field="a"] input.fm-lab-num');
    await attackNum.fill('250 ms');
    await attackNum.press('Enter');
    await page.waitForTimeout(50);
    check('typed envelope time accepts ms suffix', await page.evaluate(() => Math.abs(fmLab.patch.env[0].a - 0.25) < 0.002));
    await page.click('#fm-lab-undo');
    await page.waitForTimeout(50);
    check('undo restores envelope time', await page.evaluate((a) => Math.abs(fmLab.patch.env[0].a - a) < 0.002, initial.attack));
    await page.click('#fm-lab-undo');
    await page.waitForTimeout(50);
    check('undo restores multiplier', await page.evaluate((m) => fmLab.patch.mul[0] === m, initial.mul));
    await page.click('#fm-lab-redo');
    await page.waitForTimeout(50);
    check('redo restores multiplier', await page.evaluate(() => fmLab.patch.mul[0] === 7));

    const mulLabel = page.locator('#fm-lab-ops .fm-lab-op[data-op="0"] .fm-lab-ctrl[data-field="mul"]');
    const mulRange = mulLabel.locator('input[type="range"]');
    await mulRange.focus();
    const beforeArrow = await page.evaluate(() => fmLab.patch.mul[0]);
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(40);
    check('slider responds to keyboard arrow key', await page.evaluate((before) => fmLab.patch.mul[0] !== before, beforeArrow));

    await page.locator('#fm-lab-ops .fm-lab-op[data-op="0"] .fm-lab-mode-btn.solo').click();
    check('operator solo mutes the other operators',
      await page.evaluate(() => fmLabEffectivePatch().level.map((v) => (v > 0 ? 1 : 0)).join(',') === '1,0,0,0'));
    await page.locator('#fm-lab-ops .fm-lab-op[data-op="0"] .fm-lab-mode-btn.solo').click();
    await page.locator('#fm-lab-ops .fm-lab-op[data-op="0"] .fm-lab-mode-btn.mute').click();
    check('operator mute silences that operator',
      await page.evaluate(() => fmLabEffectivePatch().level[0] === 0 && fmLab.mute[0] === true));
    await page.locator('#fm-lab-ops .fm-lab-op[data-op="0"] .fm-lab-mode-btn.mute').click();

    await page.waitForTimeout(450);
    check('live waveform canvas paints pixels', await page.evaluate(() => {
      const c = document.getElementById('fm-lab-wave');
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n += 1;
      return n > 100;
    }));
    const dragInfo = await page.evaluate(() => {
      const c = document.getElementById('fm-lab-envelope');
      drawFmLabEnvelope();
      const h = fmLab.envHandles.find((item) => item.op === 0 && item.type === 'd');
      return { x: h.x, y: h.y, before: fmLab.patch.env[0].d, envBefore: JSON.stringify(fmLab.patch.env[0]) };
    });
    await page.locator('#fm-lab-envelope').scrollIntoViewIfNeeded();
    const envBox = await page.locator('#fm-lab-envelope').boundingBox();
    if (envBox) {
      const sx = envBox.x + dragInfo.x;
      const sy = envBox.y + dragInfo.y;
      await page.mouse.move(sx, sy);
      await page.mouse.down();
      await page.mouse.move(sx + 16, sy - 8, { steps: 5 });
      await page.mouse.up();
      await page.waitForTimeout(60);
    }
    check('dragging an envelope handle changes the envelope', await page.evaluate((before) => JSON.stringify(fmLab.patch.env[0]) !== before, dragInfo.envBefore));

    const presetId = await page.evaluate(() => {
      const options = Array.from(document.querySelectorAll('#fm-lab-preset option')).map((o) => o.value).filter(Boolean);
      return options[1] || options[0];
    });
    await page.selectOption('#fm-lab-preset', presetId);
    await page.waitForTimeout(80);
    check('preset select loads a signature patch', await page.evaluate((id) => fmLab.presetId === id, presetId));

    await page.fill('#fm-lab-bank-name', 'CI Bank Patch');
    await page.click('#fm-lab-save-bank');
    await page.waitForTimeout(60);
    const saved = await page.evaluate(() => ({
      bank: fmLabReadBank().length,
      presetId: fmLab.presetId,
      option: !!document.querySelector('#fm-lab-preset option[value^="user:"]'),
    }));
    check('user bank saves a native-named patch', saved.bank === 1 && saved.option && saved.presetId.startsWith('user:'));
    const [bankDownload] = await Promise.all([
      page.waitForEvent('download', { timeout: 10000 }),
      page.click('#fm-lab-export-bank'),
    ]);
    await bankDownload.saveAs(bankPath);
    const bankData = JSON.parse(fs.readFileSync(bankPath, 'utf8'));
    check('patch bank exports a JSON file',
      bankDownload.suggestedFilename().endsWith('.json') && bankData.format === 'ghettochip-fm-bank' &&
      bankData.patches?.length === 1 && bankData.patches[0].name === 'CI Bank Patch');
    await page.click('#fm-lab-delete-bank');
    await page.waitForTimeout(50);
    check('user bank deletes the saved patch', await page.evaluate(() => fmLabReadBank().length === 0));
    await page.locator('#fm-lab-bank-upload').setInputFiles(bankPath);
    await page.waitForFunction(() => fmLabReadBank().length === 1, null, { timeout: 5000 });
    check('patch bank imports from a JSON file',
      await page.evaluate(() => fmLabReadBank().length === 1 && fmLabReadBank()[0].name === 'CI Bank Patch'));
    await page.click('#fm-lab-delete-bank');
    await page.waitForTimeout(50);

    if (USE_FAKE_MIDI) {
      await page.click('#fm-lab-midi-enable');
      await page.waitForTimeout(120);
      const midiState = await page.evaluate(() => ({
        label: document.getElementById('fm-lab-midi-enable').textContent.trim(),
        attached: typeof window.__fakeMidi.input.onmidimessage === 'function',
      }));
      check('live MIDI enable attaches fake input', midiState.label.includes('ON') && midiState.attached);
      await page.locator('#fm-lab-ops .fm-lab-op[data-op="0"] .fm-lab-learn').first().click();
      const learnPending = await page.evaluate(() => fmLab.midiLearn?.label || '');
      check('MIDI learn arms a control', learnPending === 'OP1 MUL');
      await page.evaluate(() => {
        const input = window.__fakeMidi.input;
        input.onmidimessage({ data: [0xb0, 74, 127], target: input });
      });
      check('MIDI learn binds the incoming CC',
        await page.evaluate(() => fmLab.midiBindings['74']?.target?.label === 'OP1 MUL'));
      await page.click('#fm-lab-midi-record');
      await page.evaluate(() => {
        const input = window.__fakeMidi.input;
        input.onmidimessage({ data: [0xb0, 1, 64], target: input });
        input.onmidimessage({ data: [0xe0, 0, 0x60], target: input });
        input.onmidimessage({ data: [0x90, 69, 100], target: input });
      });
      await page.waitForTimeout(240);
      await page.evaluate(() => {
        const input = window.__fakeMidi.input;
        input.onmidimessage({ data: [0x80, 69, 0], target: input });
      });
      await page.waitForTimeout(50);
      const take = await page.evaluate(() => {
        const events = state.midiEvents?.[currentPattern]?.[fmLab.trackId] || [];
        return events[0] ? {
          note: events[0].note, vel: events[0].velocity,
          mod: Number((events[0].modulation || 0).toFixed(2)),
          bend: Math.round(events[0].bendCents || 0),
        } : null;
      });
      check('live MIDI take records note, mod wheel, and pitch bend',
        take && take.note === 69 && take.vel === 100 && Math.abs(take.mod - 0.5) < 0.03 && take.bend === 100);
      await page.click('#fm-lab-midi-record');

      await page.selectOption('#fm-lab-midi-output', 'fake-out-1');
      const outputReady = await page.evaluate(() => ({
        selected: fmLab.midiOutputId,
        ready: !!fmLab.midiOutput,
        label: document.getElementById('fm-lab-midi-clock-status').textContent,
      }));
      check('MIDI output selects a device', outputReady.selected === 'fake-out-1' && outputReady.ready && /MIDI OUT READY/.test(outputReady.label));
      await page.evaluate(() => {
        window.__fakeMidi.output.sent.length = 0;
        const lead = state.tracks.find((t) => t.id === 'lead');
        const kick = state.tracks.find((t) => t.id === 'kick');
        midiOutTrigger(lead, 0, 1, { durationSeconds: 0.1 });
        midiOutTrigger(kick, 0, 1, { durationSeconds: 0.1 });
      });
      const outMessages = await page.evaluate(() => window.__fakeMidi.output.sent.map((m) => m.data));
      const noteOns = outMessages.filter((d) => (d[0] & 0xf0) === 0x90);
      const noteOffs = outMessages.filter((d) => (d[0] & 0xf0) === 0x80);
      check('MIDI output sends note on/off with drums on channel 10',
        noteOns.length === 2 && noteOffs.length === 2 &&
        outMessages.some((d) => (d[0] & 0x0f) === 9) &&
        noteOns.every((d) => d[1] >= 0 && d[1] <= 127 && d[2] > 0));

      await page.click('#fm-lab-clock-out');
      await page.evaluate(() => {
        window.__fakeMidi.output.sent.length = 0;
        togglePlay();
      });
      await page.waitForTimeout(180);
      const clockOn = await page.evaluate(() => ({
        playing: isPlaying,
        sent: window.__fakeMidi.output.sent.map((m) => m.data[0]),
      }));
      await page.evaluate(() => togglePlay());
      await page.waitForTimeout(80);
      const clockOff = await page.evaluate(() => window.__fakeMidi.output.sent.map((m) => m.data[0]));
      check('MIDI clock out sends start, clock ticks and stop',
        clockOn.playing && clockOn.sent.includes(0xfa) &&
        clockOn.sent.filter((s) => s === 0xf8).length >= 2 && clockOff.includes(0xfc));
      await page.click('#fm-lab-clock-out');

      const bpmBeforeFollow = await page.evaluate(() => state.bpm);
      await page.click('#fm-lab-clock-in');
      const followTempo = await page.evaluate(async () => {
        const input = window.__fakeMidi.input;
        for (let i = 0; i < 7; i += 1) {
          input.onmidimessage({ data: [0xf8], target: input });
          await new Promise((resolve) => setTimeout(resolve, 25));
        }
        return {
          bpm: state.bpm,
          label: document.getElementById('fm-lab-midi-clock-status').textContent,
        };
      });
      check('follow clock sets the tempo from incoming pulses',
        followTempo.bpm > 40 && followTempo.bpm < 240 && followTempo.bpm !== bpmBeforeFollow &&
        /FOLLOWING MIDI CLOCK/.test(followTempo.label));
      const followTransport = await page.evaluate(async () => {
        const input = window.__fakeMidi.input;
        input.onmidimessage({ data: [0xfa], target: input });
        await new Promise((resolve) => setTimeout(resolve, 50));
        const started = isPlaying;
        input.onmidimessage({ data: [0xfc], target: input });
        await new Promise((resolve) => setTimeout(resolve, 50));
        return { started, stopped: !isPlaying };
      });
      check('follow clock starts and stops playback from transport messages',
        followTransport.started && followTransport.stopped);
      await page.click('#fm-lab-clock-in');
    } else {
      const midiPanel = await page.evaluate(() => ({
        button: !!document.getElementById('fm-lab-midi-enable'),
        hasWebMidi: typeof navigator.requestMIDIAccess === 'function',
        message: document.getElementById('fm-lab-midi-status')?.textContent || '',
        disabled: !!document.getElementById('fm-lab-midi-enable')?.disabled,
      }));
      check('FM Lab MIDI panel renders in this browser', midiPanel.button);
      check('Web MIDI availability is clearly reported',
        midiPanel.hasWebMidi || (midiPanel.disabled && /WEB MIDI NOT SUPPORTED HERE/.test(midiPanel.message)));
      console.log(`skip - live Web MIDI checks (${BROWSER_NAME}; has Web MIDI: ${midiPanel.hasWebMidi})`);
    }

    await page.click('#fm-lab-share');
    await page.waitForTimeout(60);
    const shareUrl = await page.locator('#fm-lab-share-output').inputValue();
    check('share button writes a share link with a patch code', shareUrl.includes('fmpatch='));
    const shareCode = decodeURIComponent(shareUrl.split('fmpatch=')[1] || '');
    await page.click('#btn-close-fm-lab');

    const sharedPage = await context.newPage();
    attach(sharedPage, 'shared');
    await sharedPage.goto(`${base}/studio/?fmpatch=${encodeURIComponent(shareCode)}`, { waitUntil: 'load', timeout: 30000 });
    await sharedPage.waitForSelector('#fm-lab-modal.open', { timeout: 10000 });
    const sharedState = await sharedPage.evaluate(() => ({
      status: document.getElementById('fm-lab-status').textContent,
      open: document.getElementById('fm-lab-modal').classList.contains('open'),
    }));
    check('shared patch link loads with preview', sharedState.open && /SHARED PATCH LOADED/.test(sharedState.status));
    await sharedPage.close();

    // ---------- Sample Lab with a real file input ----------
    await page.click('#btn-sample-lab');
    await page.waitForSelector('#sample-lab-modal.open');
    await page.locator('#sample-lab-file').setInputFiles(wavPath);
    await page.waitForFunction(() => /LOADED/i.test(document.getElementById('sample-lab-status').textContent), null, { timeout: 10000 });
    const sampleBefore = await page.evaluate(() => {
      const track = state.tracks.find((t) => t.id === sampleLab.trackId);
      const buffer = sampleLabBuffer(track);
      return { trackId: track?.id, frames: buffer?.length || 0, rate: buffer?.sampleRate || 0 };
    });
    check('Sample Lab decodes a native WAV file input', !!sampleBefore.trackId && sampleBefore.frames > 0 && sampleBefore.rate > 0);
    await page.locator('#sample-lab-pitch').check();
    await page.locator('#sample-lab-loop').check();
    await page.locator('#sample-lab-normalize').check();
    const setRange = async (id, value) => {
      await page.evaluate(({ id, value: v }) => {
        const el = document.getElementById(id);
        el.value = String(v);
        el.dispatchEvent(new Event('input', { bubbles: true }));
      }, { id, value });
    };
    await setRange('sample-lab-trim-start', 0.1);
    await setRange('sample-lab-trim-end', 0.9);
    await setRange('sample-lab-loop-start', 0.2);
    await setRange('sample-lab-loop-end', 0.6);
    await setRange('sample-lab-gain', 0.8);
    await page.waitForTimeout(100);
    const dacCfg = await page.evaluate(() => {
      const track = state.tracks.find((t) => t.id === sampleLab.trackId);
      return { ...track.dac };
    });
    check('Sample Lab controls update DAC config',
      dacCfg.pitchTrack === true && dacCfg.loop === true && dacCfg.normalize === true &&
      Math.abs(dacCfg.trimStart - 0.1) < 0.001 && Math.abs(dacCfg.loopEnd - 0.6) < 0.001);
    check('Sample Lab waveform canvas paints pixels', await page.evaluate(() => {
      const c = document.getElementById('sample-lab-wave');
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n += 1;
      return n > 100;
    }));
    // Headless Firefox on a runner without an audio device never settles
    // ctx.resume(), and its context stays suspended. Wait a short time and
    // skip the live playback check there; the Node tests cover DAC playback.
    const audioState = await page.evaluate(async () => {
      if (!audio) audio = new AudioEngine();
      const started = await Promise.race([
        audio.ctx.resume().then(() => true, () => false),
        new Promise((resolve) => setTimeout(() => resolve(audio.ctx.state === 'running'), 1500)),
      ]);
      return { started: Boolean(started) || audio.ctx.state === 'running', state: audio.ctx.state };
    });
    if (!audioState.started) {
      console.log(`skip - live DAC playback (${BROWSER_NAME} audio context stayed ${audioState.state})`);
    } else {
      const dacCall = await page.evaluate(async () => {
        await new Promise((r) => setTimeout(r, 150));
        setChipSystem('genesis_ym2612');
        await new Promise((r) => setTimeout(r, 420));
        const calls = [];
        (audio.retro?.cores || []).forEach((core) => {
          const orig = core.playDacSample.bind(core);
          core.playDacSample = (...args) => {
            calls.push({ slot: args[0], len: args[1]?.length, rate: args[2], opts: args[4] });
            return orig(...args);
          };
        });
        audio.trigger(sampleLab.trackId, undefined, 1.5);
        await new Promise((r) => setTimeout(r, 480));
        return calls[0] || null;
      });
      check('prepared sample plays through YM2612 DAC with pitch tracking and loop',
        dacCall && dacCall.len > 0 && dacCall.len < sampleBefore.frames && dacCall.rate > 30000 && dacCall.opts?.loop === true);
    }
    await page.click('#btn-close-sample-lab');

    // ---------- automation lanes ----------
    await page.click('[data-auto-id="bass"]');
    await page.waitForSelector('#auto-modal.open');
    const autoCounts = await page.evaluate(() => ({
      rows: document.querySelectorAll('#auto-lanes .auto-lane-row').length,
      cells: document.querySelectorAll('#auto-lanes .auto-cell').length,
      labeled: Array.from(document.querySelectorAll('#auto-lanes .auto-cell')).filter((el) => el.getAttribute('aria-label')).length,
      lanes: Array.from(document.querySelectorAll('#auto-curve-lane option')).map((el) => el.value),
    }));
    check('automation modal renders all ten lanes with labeled step buttons',
      autoCounts.rows === 10 && autoCounts.cells === 320 && autoCounts.labeled === autoCounts.cells &&
      ['feedback', 'alg', 'lfo', 'op1', 'op2', 'op3', 'op4', 'pitch', 'pan', 'timer'].every((lane) => autoCounts.lanes.includes(lane)));
    const cellSel = (lane, step) => `.auto-cell[data-auto-lane="${lane}"][data-auto-step="${step}"]`;
    await page.click(cellSel('feedback', 0));
    await page.click(cellSel('feedback', 0));
    await page.click(cellSel('timer', 0));
    await page.click(cellSel('op1', 0));
    await page.click(cellSel('op1', 0));
    await page.click(cellSel('op1', 1));
    await page.click(cellSel('op1', 1), { button: 'right' });
    await page.waitForTimeout(60);
    const autoStore = await page.evaluate(() => ({ ...state.patternAutomation[0].bass }));
    check('automation step clicks cycle values and right-click clears',
      autoStore.feedback[0] === 2 && autoStore.timer[0] === 'timer-arpeggio' && autoStore.op1[0] === 0.25 && autoStore.op1[1] === null);
    await page.click('#auto-view-toggle');
    await page.selectOption('#auto-curve-lane', 'pitch');
    await page.waitForTimeout(60);
    const curveInfo = await page.evaluate(() => {
      const canvas = document.getElementById('auto-curve');
      const lanes = document.getElementById('auto-lanes');
      const rect = canvas.getBoundingClientRect();
      return {
        visible: !canvas.hidden && lanes.hidden,
        left: rect.left, top: rect.top, width: rect.width, height: rect.height,
      };
    });
    await page.mouse.move(curveInfo.left + curveInfo.width * 0.05, curveInfo.top + curveInfo.height * 0.2);
    await page.mouse.down();
    await page.mouse.move(curveInfo.left + curveInfo.width * 0.05, curveInfo.top + curveInfo.height * 0.45, { steps: 4 });
    await page.mouse.up();
    await page.waitForTimeout(80);
    const curveStore = await page.evaluate(() => ({
      pitch: [...state.patternAutomation[0].bass.pitch],
      status: document.getElementById('auto-status').textContent,
      viewLabel: document.getElementById('auto-view-toggle').textContent,
    }));
    check('automation curve view drags a pitch point',
      curveInfo.visible && curveInfo.width > 100 && curveInfo.height > 50 &&
      curveStore.pitch.some((value) => value != null) && /PITCH/.test(curveStore.status) && /GRID VIEW/.test(curveStore.viewLabel));
    await page.click('#auto-view-toggle');
    await page.click('#btn-close-auto');

    // ---------- exports ----------
    const setup = await page.evaluate(() => {
      const sampleTrack = state.tracks.find((t) => t.id === sampleLab.trackId) || state.tracks.find((t) => t.dac);
      state.bpm = 120;
      state.midiTempoSteps = [];
      state.system = 'genesis_ym2612';
      state.patterns = [0, 1, 2, 3].map(() => ({}));
      state.tracks.forEach((t) => {
        state.patterns[0][t.id] = Array(32).fill(false);
        state.patterns[1][t.id] = Array(32).fill(false);
      });
      state.patternMidiNotes = [0, 1, 2, 3].map(() => ({}));
      state.midiEvents = [0, 1, 2, 3].map(() => ({}));
      state.glitchPatterns = [0, 1, 2, 3].map(() => ({}));
      state.patternMutes = [0, 1, 2, 3].map(() => ({}));
      state.patternOctaveOffsets = [0, 1, 2, 3].map(() => ({}));
      state.patternAutomation = [0, 1, 2, 3].map(() => ({}));
      state.songTimeline = [0, 1, 2, 3].map(() => Array(8).fill(false));
      state.songTimeline[0][0] = true;
      state.songTimeline[1][1] = true;
      state.timelineLength = 2;
      state.patterns[0].kick[0] = true;
      state.patterns[0].snare[0] = true;
      state.patterns[0].bass[0] = true;
      if (sampleTrack) state.patterns[0][sampleTrack.id][0] = true;
      state.patterns[1].bass[0] = true;
      state.patterns[1].hat[4] = true;
      state.midiEvents[1].lead = [{ step: 0, note: 72, velocity: 100, durationSteps: 2, modulation: 0.4, bendCents: 50 }];
      state.meta = { title: 'Browser CI Song', author: 'CI Bot' };
      state.vgmLoop = { start: 2, end: 2 };
      return { sampleTrack: sampleTrack?.id || null };
    });
    check('export fixture has a custom DAC sample track', !!setup.sampleTrack);

    await page.click('#btn-open-settings');
    await page.waitForSelector('#settings-modal.open');
    await page.fill('#vgm-title', 'Browser CI Song');
    await page.fill('#vgm-author', 'CI Bot');
    await page.fill('#vgm-loop-start', '2');
    await page.fill('#vgm-loop-end', '2');
    check('settings title/author/loop fields update state', await page.evaluate(() =>
      state.meta.title === 'Browser CI Song' && state.meta.author === 'CI Bot' &&
      state.vgmLoop.start === 2 && state.vgmLoop.end === 2));

    const download = async (selector) => {
      const [dl] = await Promise.all([
        page.waitForEvent('download', { timeout: 20000 }),
        page.click(selector),
      ]);
      const file = await dl.path();
      return { name: dl.suggestedFilename(), buf: fs.readFileSync(file) };
    };
    const vgm = await download('#btn-export-vgm');
    const vgmInfo = parseVgm(vgm.buf);
    check('VGM download has valid header, GD3, loop, and DAC data block',
      vgm.name.endsWith('.vgm') && vgmInfo.magic === 'Vgm ' &&
      vgmInfo.gd3?.title === 'Browser CI Song' && vgmInfo.gd3?.author === 'CI Bot' &&
      vgmInfo.loopOffset > 0 && vgmInfo.loopSamples === 176400 &&
      vgmInfo.hasDataBlock && vgmInfo.hasDacSeek && vgmInfo.hasDacEnable && vgm.buf.length > 10000);

    const wav = await download('#btn-export-wav');
    check('WAV download is a valid stereo 16-bit 44.1 kHz file with audio',
      wav.name.endsWith('.wav') && wav.buf.subarray(0, 4).toString() === 'RIFF' &&
      wav.buf.subarray(8, 12).toString() === 'WAVE' && wav.buf.readUInt32LE(24) === 44100 &&
      wav.buf.readUInt16LE(34) === 16 && wav.buf.length > 100000);
    const wavStatus = await page.evaluate(() => document.getElementById('workflow-status').textContent);
    check('WAV export renders through the active chip core',
      /WAV EXPORTED/.test(wavStatus) && /CHIP RENDER/.test(wavStatus) && !/LIGHTWEIGHT/.test(wavStatus));

    const vgz = await download('#btn-export-vgz');
    let vgzOk = vgz.name.endsWith('.vgz') && vgz.buf[0] === 0x1f && vgz.buf[1] === 0x8b;
    if (vgzOk) {
      try {
        const raw = zlib.gunzipSync(vgz.buf);
        const packed = parseVgm(raw);
        vgzOk = raw.subarray(0, 4).toString() === 'Vgm ' && packed.gd3?.title === 'Browser CI Song' &&
          packed.totalSamples === vgmInfo.totalSamples && packed.loopSamples === vgmInfo.loopSamples;
      } catch (_error) {
        vgzOk = false;
      }
    }
    check('.vgz download is gzip-compressed VGM for the same song', vgzOk);

    const stems = await download('#btn-export-stems');
    let zip = null;
    try { zip = parseStoredZip(stems.buf); } catch (_error) { /* handled below */ }
    check('WAV stems download is a ZIP of aligned stereo WAVs',
      stems.name.endsWith('.zip') && zip && zip.entries.length >= 2 &&
      zip.entries.every((entry) => entry.method === 0 && entry.name.endsWith('.wav') &&
        entry.data.subarray(0, 4).toString() === 'RIFF' && entry.data.subarray(8, 12).toString() === 'WAVE' &&
        entry.data.readUInt32LE(24) === 44100 && entry.data.readUInt16LE(34) === 16) &&
      new Set(zip.entries.map((entry) => entry.data.length)).size === 1);

    const systemsCheck = await page.evaluate(async (golden) => {
      const ids = ['snes_sdsp', 'nes_2a03', 'gb_dmg', ...window.RetroChips.SUPPORTED];
      const modes = {};
      for (const id of ids) {
        const result = await renderSongWavForSystem(
          [{ at: 0, duration: 0.1, kind: 'lead', freq: 440, soundId: 'lead', trackId: 'lead', baseTone: 440, pitchRatio: 1, volume: 0.7, pan: 0 }],
          0.1,
          id,
        );
        modes[id] = { mode: result.mode, bytes: result.bytes.length };
      }
      const snesBytes = await window.SnesOfflineWav.renderSongWav(golden.song.notes, golden.song.seconds, {
        tracks: golden.song.tracks.map((id) => ({ id })),
        spc: { master: 0.85, echo: 0.2, adsr: 4 },
      });
      const view = new DataView(snesBytes.buffer, snesBytes.byteOffset, snesBytes.byteLength);
      const frames = (snesBytes.length - 44) / 4;
      const mono = new Float32Array(frames);
      let peak = 0, sum = 0, crossings = 0;
      for (let i = 0; i < frames; i += 1) {
        const l = view.getInt16(44 + i * 4, true) / 32768;
        const r = view.getInt16(46 + i * 4, true) / 32768;
        const m = (l + r) / 2;
        mono[i] = m;
        peak = Math.max(peak, Math.abs(l), Math.abs(r));
        sum += m * m;
        if (i > 0 && ((mono[i - 1] <= 0 && m > 0) || (mono[i - 1] >= 0 && m < 0))) crossings += 1;
      }
      const bands = [55, 110, 220, 440, 880, 1760, 3520, 7040].map((freq) => {
        const n = mono.length;
        const k = Math.round((n * freq) / 44100);
        const w = (2 * Math.PI * k) / n;
        const c = 2 * Math.cos(w);
        let s1 = 0, s2 = 0;
        for (let i = 0; i < n; i += 1) { const s0 = mono[i] + c * s1 - s2; s2 = s1; s1 = s0; }
        return Math.sqrt(Math.max(0, s1 * s1 + s2 * s2 - c * s1 * s2)) / n;
      });
      return {
        modes,
        snes: {
          sampleRate: view.getUint32(24, true), channels: view.getUint16(22, true), bits: view.getUint16(34, true),
          seconds: frames / 44100, peak, rms: Math.sqrt(sum / Math.max(1, frames)),
          zeroCrossRate: crossings / (frames / 44100), bands,
        },
      };
    }, GOLDEN);
    check('WAV export dispatches to chip cores for all sixteen systems',
      Object.keys(systemsCheck.modes).length === 16 &&
      Object.values(systemsCheck.modes).every((item) => item.mode === 'CHIP RENDER' && item.bytes > 1000));
    const snesDiffs = compareGoldenFingerprint(systemsCheck.snes, GOLDEN.systems.snes_sdsp);
    check('browser S-DSP WAV matches the golden fingerprint', snesDiffs.length === 0);

    const midi = await download('#btn-export-midi');
    check('MIDI download has SMF header and non-empty tracks', midi.name.endsWith('.mid') && midi.buf.subarray(0, 4).toString() === 'MThd' && midi.buf.length > 100);
    const parsedMidi = await page.evaluate((bytes) => {
      const parsed = window.GhettochipMidi.parseMidiFile(new Uint8Array(bytes).buffer);
      const lead = parsed.tracks.find((t) => /LEAD/i.test(t.name || ''));
      return {
        names: parsed.tracks.map((t) => `${t.name}:${t.channel}`),
        lead: lead?.notes?.[0] ? {
          mod: Number((lead.notes[0].modulation ?? -1).toFixed(2)),
          bend: Math.round(lead.notes[0].bendCents ?? 0),
        } : null,
      };
    }, Array.from(midi.buf));
    check('exported MIDI carries LEAD mod wheel and pitch bend, drums on channel 9',
      parsedMidi.lead && Math.abs(parsedMidi.lead.mod - 0.4) < 0.05 && parsedMidi.lead.bend === 50 &&
      parsedMidi.names.some((n) => /^KICK:9$/.test(n)));
    await page.click('#btn-close-settings');

    // ---------- autosave + recovery ----------
    const autosaveTitle = 'Autosave Browser Check';
    const autosaveStored = await page.evaluate((title) => {
      state.meta = { ...(state.meta || {}), title };
      runAutosave(true);
      const saved = JSON.parse(localStorage.getItem('ghettochip_studio_autosave_v1') || 'null');
      return saved?.project?.meta?.title || '';
    }, autosaveTitle);
    check('autosave writes the project to browser storage', autosaveStored === autosaveTitle);
    await page.reload({ waitUntil: 'load', timeout: 30000 });
    await page.waitForSelector('#btn-fm-lab');
    const bannerState = await page.evaluate(() => ({
      open: document.getElementById('autosave-banner').classList.contains('open'),
      text: document.getElementById('autosave-banner-text').textContent,
    }));
    check('recovery banner appears after reload', bannerState.open && /SAVED/.test(bannerState.text));
    await page.evaluate(() => document.getElementById('autosave-restore').click());
    await page.waitForFunction((title) => state.meta?.title === title, autosaveTitle, { timeout: 5000 });
    check('RESTORE brings back the autosaved project',
      await page.evaluate((title) => state.meta?.title === title && !document.getElementById('autosave-banner').classList.contains('open'), autosaveTitle));

    // ---------- keyboard access + mobile layout ----------
    await page.click('#btn-fm-lab');
    await page.waitForSelector('#fm-lab-modal.open');
    const algKeyboard = page.locator('#fm-lab-alg-grid [data-alg="3"]');
    await algKeyboard.focus();
    await page.keyboard.press('Enter');
    await page.waitForTimeout(60);
    check('algorithm buttons work with keyboard focus + Enter', await page.evaluate(() => fmLab.patch.alg === 3));
    await page.locator('#fm-lab-undo').focus();
    await page.keyboard.press('Tab');
    check('Tab moves focus to another control', await page.evaluate(() => document.activeElement && document.activeElement !== document.body));
    await page.click('#btn-close-fm-lab');

    const mobile = await context.newPage();
    attach(mobile, 'mobile');
    await mobile.setViewportSize({ width: 390, height: 844 });
    await mobile.goto(`${base}/studio/`, { waitUntil: 'load', timeout: 30000 });
    await mobile.waitForSelector('#btn-fm-lab');
    await mobile.waitForTimeout(200);
    const mobileBanner = await mobile.evaluate(() => {
      const banner = document.getElementById('autosave-banner');
      const open = banner.classList.contains('open');
      if (open) document.getElementById('autosave-dismiss').click();
      return { open, dismissed: !banner.classList.contains('open') };
    });
    check('autosave recovery banner can be dismissed', !mobileBanner.open || mobileBanner.dismissed);
    await mobile.click('#btn-fm-lab');
    await mobile.waitForSelector('#fm-lab-modal.open');
    const mobileFit = await mobile.evaluate(() => {
      const content = document.querySelector('#fm-lab-modal .modal-content');
      const rect = content.getBoundingClientRect();
      return {
        left: rect.left, right: rect.right, width: rect.width, viewport: window.innerWidth,
        scrollable: content.scrollWidth > content.clientWidth + 4 ? 'horizontal' : 'fits',
      };
    });
    check('FM Lab modal fits a 390px mobile viewport', mobileFit.left >= -1 && mobileFit.right <= mobileFit.viewport + 1 && mobileFit.width <= mobileFit.viewport);
    await mobile.click('#btn-close-fm-lab');
    await mobile.click('#btn-sample-lab');
    await mobile.waitForSelector('#sample-lab-modal.open');
    const mobileSampleFit = await mobile.evaluate(() => {
      const rect = document.querySelector('#sample-lab-modal .modal-content').getBoundingClientRect();
      return { left: rect.left, right: rect.right, viewport: window.innerWidth };
    });
    check('Sample Lab modal fits a 390px mobile viewport', mobileSampleFit.left >= -1 && mobileSampleFit.right <= mobileSampleFit.viewport + 1);
    await mobile.close();

    check('no page errors during browser flow', errors.length === 0);
    console.log(`studio-browser: ${checks.length} checks passed`);
  } finally {
    try { fs.unlinkSync(wavPath); } catch (_error) { /* ignore */ }
    try { fs.unlinkSync(bankPath); } catch (_error) { /* ignore */ }
    await browser.close();
    server.close();
  }
}

run().catch((error) => {
  console.error(error && error.stack ? error.stack : String(error));
  process.exit(1);
});
