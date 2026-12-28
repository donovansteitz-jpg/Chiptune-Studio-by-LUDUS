// Real-browser smoke test for the studio.
// Run: node tests/studio-browser.test.cjs
// Needs Playwright (npm install playwright). Set PW_CHROMIUM_EXECUTABLE to use
// an existing Chromium binary, or STUDIO_STATIC_ROOT to serve another folder.
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

let chromium;
try {
  ({ chromium } = require('playwright'));
} catch (_error) {
  try {
    ({ chromium } = require('playwright-core'));
  } catch (_error2) {
    console.error('studio-browser: install Playwright first (npm install playwright).');
    process.exit(2);
  }
}

const STATIC_ROOT = path.resolve(
  process.env.STUDIO_STATIC_ROOT || path.join(__dirname, '..', 'public'),
);
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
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

async function run() {
  if (!fs.existsSync(path.join(STATIC_ROOT, 'studio/index.html'))) {
    throw new Error(`studio/index.html not found under ${STATIC_ROOT}`);
  }
  const server = await startServer();
  const base = `http://127.0.0.1:${server.address().port}`;
  const launchOptions = {
    headless: true,
    args: ['--no-sandbox', '--disable-gpu', '--autoplay-policy=no-user-gesture-required'],
  };
  if (process.env.PW_CHROMIUM_EXECUTABLE) {
    launchOptions.executablePath = process.env.PW_CHROMIUM_EXECUTABLE;
  }
  const browser = await chromium.launch(launchOptions);
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  await context.addInitScript(() => {
    const fakeInput = {
      id: 'fake-in-1', name: 'Fake Keys', manufacturer: 'Test', state: 'connected', onmidimessage: null,
    };
    const inputs = new Map([['fake-in-1', fakeInput]]);
    window.__fakeMidi = { input: fakeInput };
    navigator.requestMIDIAccess = async () => ({ inputs, onstatechange: null });
  });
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
    if (!condition) throw new Error(`FAILED: ${name}`);
  };
  const wavPath = path.join(os.tmpdir(), `ghettochip-browser-${process.pid}.wav`);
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

    // ---------- FM Lab with native inputs ----------
    await page.click('#btn-fm-lab');
    await page.waitForSelector('#fm-lab-modal.open');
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
    await page.click('#fm-lab-delete-bank');
    await page.waitForTimeout(50);
    check('user bank deletes the saved patch', await page.evaluate(() => fmLabReadBank().length === 0));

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
    const dacCall = await page.evaluate(async () => {
      if (!audio) audio = new AudioEngine();
      try { await audio.ctx.resume(); } catch (_e) { /* ignore */ }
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
    await page.click('#btn-close-sample-lab');

    // ---------- automation lanes ----------
    await page.click('[data-auto-id="bass"]');
    await page.waitForSelector('#auto-modal.open');
    const autoCounts = await page.evaluate(() => ({
      rows: document.querySelectorAll('#auto-lanes .auto-lane-row').length,
      cells: document.querySelectorAll('#auto-lanes .auto-cell').length,
      labeled: Array.from(document.querySelectorAll('#auto-lanes .auto-cell')).filter((el) => el.getAttribute('aria-label')).length,
    }));
    check('automation modal renders 5 lanes with labeled step buttons',
      autoCounts.rows === 5 && autoCounts.cells === 160 && autoCounts.labeled === 160);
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
    for (const item of checks) console.log(`ok - ${item.name}`);
    console.log(`studio-browser: ${checks.length} checks passed`);
  } finally {
    try { fs.unlinkSync(wavPath); } catch (_error) { /* ignore */ }
    await browser.close();
    server.close();
  }
}

run().catch((error) => {
  console.error(error && error.stack ? error.stack : String(error));
  process.exit(1);
});
