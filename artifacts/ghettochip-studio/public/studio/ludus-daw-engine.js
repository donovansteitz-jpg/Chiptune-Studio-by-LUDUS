(function () {
  "use strict";

  const SYSTEM_PRICES_CENTS = {
    snes_sdsp: 0,
    gb_dmg: 399,
    gbc_cgb: 399,
    gba_agb: 399,
    genesis_ym2612: 399,
    gamegear_sn76489: 399,
    n64_rcp: 399,
    nes_2a03: 399,
    ngpc_t6w28: 399,
    lynx_mikey: 399,
    wonderswan_wsc: 399,
  };

  const PACK_PRICES_CENTS = {
    dlc_megaman: 100,
    dlc_pokemon: 100,
    dlc_kirby: 100,
    dlc_sonic: 100,
    dlc_smb: 100,
    dlc_smw: 100,
    dlc_yoshi: 100,
    dlc_smash: 100,
  };

  const STORAGE_KEY = "ludus_unlocked_v1";
  function loadUnlocked() {
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
      return {
        systems: Array.isArray(parsed.systems) ? parsed.systems : ["snes_sdsp"],
        packs: Array.isArray(parsed.packs) ? parsed.packs : [],
      };
    } catch {
      return { systems: ["snes_sdsp"], packs: [] };
    }
  }

  function saveUnlocked(state) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {}
  }

  const LudusPaywall = {
    state: loadUnlocked(),
    isSystemUnlocked(id) {
      if (!id || id === "snes_sdsp" || (SYSTEM_PRICES_CENTS[id] ?? 399) === 0) return true;
      return this.state.systems.includes(id);
    },
    isPackUnlocked(id) {
      if (!id) return true;
      if ((PACK_PRICES_CENTS[id] ?? 100) === 0) return true;
      return this.state.packs.includes(id);
    },
    unlockSystem(id) {
      if (!this.state.systems.includes(id)) {
        this.state.systems.push(id);
        saveUnlocked(this.state);
      }
    },
    unlockPack(id) {
      if (!this.state.packs.includes(id)) {
        this.state.packs.push(id);
        saveUnlocked(this.state);
      }
    },
    promptUnlockSystem(id, label) {
      const price = ((SYSTEM_PRICES_CENTS[id] ?? 399) / 100).toFixed(2);
      const ok = window.confirm(
        `Paywall: Unlock ${label || id} system module for $${price}?\n\nClick OK to unlock locally for testing (connect Stripe Checkout in production for live charges).`
      );
      if (ok) {
        this.unlockSystem(id);
        return true;
      }
      return false;
    },
    promptUnlockPack(id, label) {
      const price = ((PACK_PRICES_CENTS[id] ?? 100) / 100).toFixed(2);
      const ok = window.confirm(
        `Paywall: Unlock ${label || id} sample pack for $${price}?\n\nClick OK to unlock locally for testing (connect Stripe Checkout in production for live charges).`
      );
      if (ok) {
        this.unlockPack(id);
        return true;
      }
      return false;
    },
  };

  window.LudusPaywall = LudusPaywall;

  const CONSOLE_ENGINES = {
    snes_sdsp: {
      id: "snes_sdsp",
      name: "Super Nintendo (SNES)",
      renderPath: "32KHZ → BRR → S-DSP",
      voiceType: "brr_sample",
      stepsPerQuant: 1,
      lpFreq: 11200,
      echoMix: 0.28,
    },
    nes_2a03: {
      id: "nes_2a03",
      name: "Nintendo Entertainment System (NES)",
      renderPath: "1.79MHZ → RICOH 2A03 APU",
      voiceType: "nes_pulse_tri",
      stepsPerQuant: 1,
      lpFreq: 9000,
      echoMix: 0.05,
    },
    n64_rcp: {
      id: "n64_rcp",
      name: "Nintendo 64 (N64)",
      renderPath: "48KHZ → RCP RSP + AI",
      voiceType: "n64_wavetable",
      stepsPerQuant: 1,
      lpFreq: 14500,
      echoMix: 0.22,
    },
    gb_dmg: {
      id: "gb_dmg",
      name: "Game Boy (DMG)",
      renderPath: "4.19MHZ → LR35902 4-CH",
      voiceType: "gb_dmg_apu",
      stepsPerQuant: 1,
      lpFreq: 7600,
      echoMix: 0.04,
    },
    gbc_cgb: {
      id: "gbc_cgb",
      name: "Game Boy Color (GBC)",
      renderPath: "8.38MHZ → CGB STEREO APU",
      voiceType: "gbc_stereo_apu",
      stepsPerQuant: 1,
      lpFreq: 9600,
      echoMix: 0.08,
    },
    gba_agb: {
      id: "gba_agb",
      name: "Game Boy Advance (GBA)",
      renderPath: "16.78MHZ → AGB DMA + PSG",
      voiceType: "gba_hybrid",
      stepsPerQuant: 1,
      lpFreq: 13200,
      echoMix: 0.14,
    },
    gamegear_sn76489: {
      id: "gamegear_sn76489",
      name: "Sega Game Gear",
      renderPath: "3.58MHZ → GG STEREO PSG",
      voiceType: "gg_psg",
      stepsPerQuant: 1,
      lpFreq: 9200,
      echoMix: 0.06,
    },
    ngpc_t6w28: {
      id: "ngpc_t6w28",
      name: "Neo Geo Pocket Color",
      renderPath: "6.14MHZ → T6W28 DUAL PSG",
      voiceType: "ngpc_psg",
      stepsPerQuant: 1,
      lpFreq: 10400,
      echoMix: 0.08,
    },
    lynx_mikey: {
      id: "lynx_mikey",
      name: "Atari Lynx",
      renderPath: "16MHZ → MIKEY LFSR 4-CH",
      voiceType: "lynx_lfsr",
      stepsPerQuant: 1,
      lpFreq: 8200,
      echoMix: 0.05,
    },
    wonderswan_wsc: {
      id: "wonderswan_wsc",
      name: "Bandai WonderSwan / WSC",
      renderPath: "3.07MHZ → WSC 4-CH WAVE",
      voiceType: "wsc_wave",
      stepsPerQuant: 1,
      lpFreq: 10800,
      echoMix: 0.1,
    },
  };

  const STARTER_CHANNELS = [
    {
      id: "ch_lead",
      name: "LEAD · PULSE / BRR",
      role: "lead",
      muted: false,
      solo: false,
      volume: 0.72,
      pan: -0.15,
      notes: [60, 0, 63, 0, 67, 0, 72, 70, 67, 0, 63, 0, 65, 0, 67, 0, 72, 0, 74, 0, 75, 0, 72, 67, 65, 0, 63, 0, 60, 0, 0, 0],
    },
    {
      id: "ch_bass",
      name: "BASS · TRI / WAVE",
      role: "bass",
      muted: false,
      solo: false,
      volume: 0.82,
      pan: 0.0,
      notes: [36, 0, 36, 48, 36, 0, 43, 0, 39, 0, 39, 51, 39, 0, 46, 0, 41, 0, 41, 53, 41, 0, 48, 0, 43, 0, 43, 36, 43, 39, 41, 43],
    },
    {
      id: "ch_kick",
      name: "KICK · CHIP PUNCH",
      role: "kick",
      muted: false,
      solo: false,
      volume: 0.88,
      pan: 0.0,
      notes: [36, 0, 0, 0, 36, 0, 0, 0, 36, 0, 0, 0, 36, 0, 36, 0, 36, 0, 0, 0, 36, 0, 0, 0, 36, 0, 36, 0, 36, 0, 41, 0],
    },
    {
      id: "ch_snare",
      name: "SNARE · LFSR NOISE",
      role: "snare",
      muted: false,
      solo: false,
      volume: 0.62,
      pan: 0.18,
      notes: [0, 0, 48, 0, 0, 0, 48, 0, 0, 0, 48, 0, 0, 0, 48, 48, 0, 0, 48, 0, 0, 0, 48, 0, 0, 0, 48, 0, 48, 48, 48, 48],
    },
  ];

  function midiToFreq(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  function createNoiseBuffer(ctx, durationSec = 0.25, periodic = false) {
    const len = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let lfsr = 0x7fff;
    const period = periodic ? 127 : 32767;
    let hold = 0;
    for (let i = 0; i < len; i++) {
      if (i % 4 === 0) {
        const bit = ((lfsr >> 0) ^ (lfsr >> 1)) & 1;
        lfsr = (lfsr >> 1) | (bit << 14);
        if (i % period === 0) lfsr |= 1;
        hold = (lfsr & 1) ? 0.85 : -0.85;
      }
      data[i] = hold;
    }
    return buf;
  }

  class LudusHandheldDawEngine {
    constructor() {
      this.ctx = null;
      this.masterGain = null;
      this.filterNode = null;
      this.consoleId = "nes_2a03";
      this.bpm = 128;
      this.isPlaying = false;
      this.songMode = false;
      this.currentStep = 0;
      this.songPos = 1;
      this.timerId = null;
      this.channels = JSON.parse(JSON.stringify(STARTER_CHANNELS));
      this.patterns = [
        JSON.parse(JSON.stringify(STARTER_CHANNELS)),
        JSON.parse(JSON.stringify(STARTER_CHANNELS)).map((ch) => ({
          ...ch,
          notes: ch.notes.slice().reverse(),
        })),
      ];
      this.activePatternIndex = 0;
    }

    ensureAudio() {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
        this.filterNode = this.ctx.createBiquadFilter();
        this.filterNode.type = "lowpass";
        this.filterNode.frequency.value = CONSOLE_ENGINES[this.consoleId].lpFreq;
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = 0.7;
        this.filterNode.connect(this.masterGain);
        this.masterGain.connect(this.ctx.destination);
      }
      if (this.ctx.state === "suspended") {
        void this.ctx.resume();
      }
      return this.ctx;
    }

    setConsole(consoleId) {
      if (consoleId && !LudusPaywall.isSystemUnlocked(consoleId)) {
        const eng = CONSOLE_ENGINES[consoleId];
        const unlocked = LudusPaywall.promptUnlockSystem(consoleId, eng ? eng.name : consoleId);
        if (!unlocked) {
          this.updateUiReadouts();
          this.renderChannelRack();
          return;
        }
      }
      if (CONSOLE_ENGINES[consoleId]) {
        this.consoleId = consoleId;
        if (this.filterNode && this.ctx) {
          this.filterNode.frequency.setTargetAtTime(CONSOLE_ENGINES[consoleId].lpFreq, this.ctx.currentTime, 0.02);
        }
      }
      this.updateUiReadouts();
    }

    triggerVoice(channel, midiNote, whenTime = null) {
      const ctx = this.ensureAudio();
      if (!ctx || !midiNote) return;
      const anySolo = this.channels.some((c) => c.solo);
      if (channel.muted || (anySolo && !channel.solo)) return;

      const t = whenTime ?? ctx.currentTime;
      const eng = CONSOLE_ENGINES[this.consoleId] || CONSOLE_ENGINES.nes_2a03;
      const freq = midiToFreq(midiNote);
      const vGain = ctx.createGain();
      const panner = typeof ctx.createStereoPanner === "function" ? ctx.createStereoPanner() : null;
      if (panner) {
        const stereoScale = eng.voiceType.includes("stereo") || eng.id === "gbc_cgb" || eng.id === "gamegear_sn76489" ? 1.0 : 0.45;
        panner.pan.setValueAtTime(channel.pan * stereoScale, t);
      }

      const targetChain = panner ? (panner.connect(this.filterNode), panner) : this.filterNode;
      vGain.connect(targetChain);

      if (channel.role === "snare") {
        const src = ctx.createBufferSource();
        src.buffer = createNoiseBuffer(ctx, 0.14, eng.id === "gb_dmg" || eng.id === "lynx_mikey");
        vGain.gain.setValueAtTime(channel.volume * 0.45, t);
        vGain.gain.exponentialRampToValueAtTime(0.001, t + 0.13);
        src.connect(vGain);
        src.start(t);
        src.stop(t + 0.14);
        return;
      }

      const osc = ctx.createOscillator();
      if (channel.role === "kick") {
        osc.type = eng.id === "snes_sdsp" || eng.id === "n64_rcp" ? "sine" : "triangle";
        osc.frequency.setValueAtTime(Math.max(110, freq * 3.5), t);
        osc.frequency.exponentialRampToValueAtTime(Math.max(36, freq * 0.65), t + 0.14);
        vGain.gain.setValueAtTime(channel.volume * 0.65, t);
        vGain.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
        osc.connect(vGain);
        osc.start(t);
        osc.stop(t + 0.17);
        return;
      }

      if (eng.voiceType === "nes_pulse_tri" || eng.voiceType === "gb_dmg_apu" || eng.voiceType === "gbc_stereo_apu" || eng.voiceType === "gg_psg") {
        osc.type = channel.role === "bass" ? "triangle" : "square";
      } else if (eng.voiceType === "n64_rcp" || eng.voiceType === "snes_sdsp" || eng.voiceType === "wsc_wave") {
        osc.type = channel.role === "bass" ? "sawtooth" : "triangle";
      } else {
        osc.type = channel.role === "bass" ? "square" : "sawtooth";
      }

      osc.frequency.setValueAtTime(freq, t);
      if (eng.voiceType === "gb_dmg_apu" || eng.voiceType === "nes_pulse_tri") {
        // Classic 8-bit frequency sweep / stepped decay feel
        osc.frequency.setValueAtTime(freq * 1.015, t + 0.02);
        osc.frequency.setValueAtTime(freq, t + 0.04);
      }

      const dur = channel.role === "bass" ? 0.16 : 0.14;
      vGain.gain.setValueAtTime(0.001, t);
      vGain.gain.linearRampToValueAtTime(channel.volume * 0.28, t + 0.008);
      vGain.gain.exponentialRampToValueAtTime(0.001, t + dur);

      osc.connect(vGain);
      osc.start(t);
      osc.stop(t + dur + 0.02);
    }

    stepOnce() {
      const ctx = this.ensureAudio();
      const now = ctx ? ctx.currentTime : 0;
      for (const ch of this.channels) {
        const note = ch.notes[this.currentStep % ch.notes.length];
        if (note) {
          this.triggerVoice(ch, note, now);
        }
      }
      this.updateRackUi();
      this.currentStep = (this.currentStep + 1) % 32;
      if (this.currentStep === 0 && this.songMode) {
        this.songPos = (this.songPos % 16) + 1;
        this.activePatternIndex = (this.songPos - 1) % this.patterns.length;
        this.channels = JSON.parse(JSON.stringify(this.patterns[this.activePatternIndex]));
      }
    }

    play() {
      this.ensureAudio();
      this.stop();
      this.isPlaying = true;
      const stepMs = Math.max(45, Math.round((60 / (this.bpm || 128) / 4) * 1000));
      this.stepOnce();
      this.timerId = window.setInterval(() => this.stepOnce(), stepMs);
      this.updateUiReadouts();
    }

    stop() {
      this.isPlaying = false;
      if (this.timerId !== null) {
        clearInterval(this.timerId);
        this.timerId = null;
      }
      this.updateUiReadouts();
    }

    toggleStep(chIdx, stepIdx) {
      const ch = this.channels[chIdx];
      if (!ch) return;
      const defaultMidi = ch.role === "bass" ? 36 : ch.role === "kick" ? 36 : ch.role === "snare" ? 48 : 67;
      ch.notes[stepIdx] = ch.notes[stepIdx] ? 0 : defaultMidi;
      if (ch.notes[stepIdx]) {
        this.triggerVoice(ch, ch.notes[stepIdx]);
      }
      this.patterns[this.activePatternIndex] = JSON.parse(JSON.stringify(this.channels));
      this.updateRackUi();
    }

    updateUiReadouts() {
      const eng = CONSOLE_ENGINES[this.consoleId] || CONSOLE_ENGINES.nes_2a03;
      document.querySelectorAll("div, span, strong").forEach((el) => {
        if (el.children.length === 0) {
          const txt = (el.textContent || "").trim();
          if (/32KHZ\s*→\s*BRR\s*→\s*S-DSP|MHZ\s*→|KHZ\s*→/.test(txt)) {
            el.textContent = eng.renderPath;
          } else if (/^POS:\s*\d+$/.test(txt) || /^\d{2}$/.test(txt)) {
            if (el.parentElement && /POS:/i.test(el.parentElement.textContent || "")) {
              el.textContent = String(this.songPos).padStart(2, "0");
            }
          }
        }
      });
    }

    renderChannelRack() {
      const container = document.getElementById("ludus-daw-rack");
      if (!container) return;

      const eng = CONSOLE_ENGINES[this.consoleId] || CONSOLE_ENGINES.nes_2a03;
      const consoleOptions = Object.values(CONSOLE_ENGINES)
        .map((c) => `<option value="${c.id}" ${c.id === this.consoleId ? "selected" : ""}>${c.name}</option>`)
        .join("");

      const rowsHtml = this.channels
        .map((ch, chIdx) => {
          const stepsHtml = ch.notes
            .slice(0, 16)
            .map((note, sIdx) => {
              const active = Boolean(note);
              const isPlayhead = this.isPlaying && (this.currentStep % 16) === sIdx;
              return `<button type="button" data-ch="${chIdx}" data-step="${sIdx}" style="height:26px;border-radius:4px;border:1px solid ${
                isPlayhead ? "#ef3b3b" : active ? "#0f0f0f" : "#cbd5e1"
              };background:${
                active ? (ch.role === "kick" ? "#ef3b3b" : ch.role === "bass" ? "#0f0f0f" : "#f59e0b") : "#f8fafc"
              };color:${active ? "#ffffff" : "#475569"};font-size:10px;font-weight:700;cursor:pointer;">${
                sIdx + 1
              }</button>`;
            })
            .join("");

          return `<div style="border:1px solid #cbd5e1;border-radius:8px;background:#ffffff;padding:8px;margin-bottom:8px;">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:6px;flex-wrap:wrap;">
              <strong style="font-size:11px;color:#0f0f0f;">${ch.name}</strong>
              <div style="display:flex;gap:4px;align-items:center;">
                <button type="button" data-mute="${chIdx}" style="padding:2px 6px;font-size:10px;font-weight:700;border-radius:4px;border:1px solid #0f0f0f;background:${ch.muted ? "#ef3b3b" : "#f1f5f9"};color:${ch.muted ? "#fff" : "#0f0f0f"};cursor:pointer;">${ch.muted ? "MUTED" : "MUTE"}</button>
                <button type="button" data-solo="${chIdx}" style="padding:2px 6px;font-size:10px;font-weight:700;border-radius:4px;border:1px solid #0f0f0f;background:${ch.solo ? "#f59e0b" : "#f1f5f9"};color:#0f0f0f;cursor:pointer;">SOLO</button>
                <input type="range" min="0" max="1" step="0.05" value="${ch.volume}" data-vol="${chIdx}" aria-label="${ch.name} volume" style="width:64px;" />
              </div>
            </div>
            <div style="display:grid;grid-template-columns:repeat(16,minmax(0,1fr));gap:3px;">${stepsHtml}</div>
          </div>`;
        })
        .join("");

      container.innerHTML = `
        <div style="border:1px solid #0f0f0f;border-radius:8px;background:#f8fafc;padding:10px;margin-top:8px;">
          <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;">
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              <span style="font-size:10px;font-weight:800;letter-spacing:0.06em;color:#0f0f0f;">CHIP ENGINE:</span>
              <select id="ludus-console-select" style="padding:4px 8px;border-radius:6px;border:1px solid #0f0f0f;background:#ffffff;color:#0f0f0f;font-size:11px;font-weight:700;">
                ${consoleOptions}
              </select>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <button type="button" id="ludus-daw-play" style="padding:4px 10px;border-radius:6px;border:1px solid #0f0f0f;background:${this.isPlaying ? "#ef3b3b" : "#0f0f0f"};color:#ffffff;font-size:11px;font-weight:700;cursor:pointer;">${this.isPlaying ? "■ STOP" : "▶ PLAY SEQ"}</button>
              <button type="button" id="ludus-daw-mode" style="padding:4px 10px;border-radius:6px;border:1px solid #0f0f0f;background:${this.songMode ? "#2563eb" : "#ffffff"};color:${this.songMode ? "#ffffff" : "#0f0f0f"};font-size:11px;font-weight:700;cursor:pointer;">${this.songMode ? "MODE: SONG" : "MODE: PAT"}</button>
              <button type="button" id="ludus-daw-reset-starter" style="padding:4px 10px;border-radius:6px;border:1px solid #0f0f0f;background:#ffffff;color:#0f0f0f;font-size:11px;font-weight:700;cursor:pointer;">LOAD STARTER</button>
            </div>
          </div>
          ${rowsHtml}
        </div>
      `;

      const sel = document.getElementById("ludus-console-select");
      if (sel) {
        sel.onchange = (e) => {
          this.setConsole(e.target.value);
          this.renderChannelRack();
        };
      }
      const playBtn = document.getElementById("ludus-daw-play");
      if (playBtn) {
        playBtn.onclick = () => (this.isPlaying ? this.stop() : this.play());
      }
      const modeBtn = document.getElementById("ludus-daw-mode");
      if (modeBtn) {
        modeBtn.onclick = () => {
          this.songMode = !this.songMode;
          this.renderChannelRack();
        };
      }
      const resetBtn = document.getElementById("ludus-daw-reset-starter");
      if (resetBtn) {
        resetBtn.onclick = () => {
          this.channels = JSON.parse(JSON.stringify(STARTER_CHANNELS));
          this.currentStep = 0;
          this.renderChannelRack();
          this.triggerVoice(this.channels[0], 60);
        };
      }

      container.querySelectorAll("button[data-ch]").forEach((btn) => {
        btn.onclick = () => {
          const cIdx = Number(btn.getAttribute("data-ch"));
          const sIdx = Number(btn.getAttribute("data-step"));
          this.toggleStep(cIdx, sIdx);
        };
      });
      container.querySelectorAll("button[data-mute]").forEach((btn) => {
        btn.onclick = () => {
          const cIdx = Number(btn.getAttribute("data-mute"));
          if (this.channels[cIdx]) {
            this.channels[cIdx].muted = !this.channels[cIdx].muted;
            this.renderChannelRack();
          }
        };
      });
      container.querySelectorAll("button[data-solo]").forEach((btn) => {
        btn.onclick = () => {
          const cIdx = Number(btn.getAttribute("data-solo"));
          if (this.channels[cIdx]) {
            this.channels[cIdx].solo = !this.channels[cIdx].solo;
            this.renderChannelRack();
          }
        };
      });
      container.querySelectorAll("input[data-vol]").forEach((inp) => {
        inp.oninput = () => {
          const cIdx = Number(inp.getAttribute("data-vol"));
          if (this.channels[cIdx]) {
            this.channels[cIdx].volume = Number(inp.value);
          }
        };
      });
    }

    updateRackUi() {
      this.renderChannelRack();
      this.updateUiReadouts();
    }

    mount() {
      if (document.getElementById("ludus-daw-rack")) {
        this.renderChannelRack();
        return;
      }
      let target = null;
      document.querySelectorAll("div, section").forEach((el) => {
        if (!target && /CHANNEL RACK,\s*MIXER\s*&\s*PATTERN MUTES/i.test(el.textContent || "") && el.textContent.length < 600) {
          target = el;
        }
      });
      const host = document.createElement("div");
      host.id = "ludus-daw-rack";
      if (target && target.parentElement) {
        target.insertAdjacentElement("afterend", host);
      } else {
        document.body.appendChild(host);
      }
      this.renderChannelRack();
      this.updateUiReadouts();
    }
  }

  const daw = new LudusHandheldDawEngine();
  window.LudusHandheldDawEngine = daw;

  const startMount = () => {
    daw.mount();
    const recheck = setInterval(() => {
      if (!document.getElementById("ludus-daw-rack")) daw.mount();
      daw.updateUiReadouts();
    }, 1500);
    setTimeout(() => clearInterval(recheck), 12000);
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", startMount);
  } else {
    startMount();
  }
})();
