(function () {
  "use strict";

  const CHIP_PROFILES = {
    none: { label: "CLEAN · 48KHZ", rate: 48000, bits: 16, drive: 0.0, lpFreq: 20000, hpFreq: 20 },
    snes_sdsp: { label: "32KHZ → BRR → S-DSP", rate: 32000, bits: 16, drive: 0.12, lpFreq: 11500, hpFreq: 35 },
    nes_2a03: { label: "1.79MHZ → 2A03 APU", rate: 22050, bits: 4, drive: 0.28, lpFreq: 9200, hpFreq: 55 },
    gb_dmg: { label: "4.19MHZ → DMG-CPU APU", rate: 16384, bits: 4, drive: 0.32, lpFreq: 7800, hpFreq: 90 },
    gbc_cgb: { label: "8.38MHZ → CGB STEREO", rate: 22050, bits: 4, drive: 0.24, lpFreq: 9800, hpFreq: 75 },
    gba_agb: { label: "16.78MHZ → GBA DIRECT SOUND", rate: 32768, bits: 8, drive: 0.18, lpFreq: 13000, hpFreq: 50 },
    genesis_ym2612: { label: "7.67MHZ → YM2612 + PSG", rate: 26632, bits: 9, drive: 0.35, lpFreq: 10500, hpFreq: 40 },
    gamegear_sn76489: { label: "3.58MHZ → GG STEREO PSG", rate: 22050, bits: 4, drive: 0.26, lpFreq: 9400, hpFreq: 80 },
    sms_sn76489: { label: "3.58MHZ → SN76489 PSG", rate: 22050, bits: 4, drive: 0.28, lpFreq: 9000, hpFreq: 85 },
    n64_rcp: { label: "62.5MHZ → N64 RCP RSP", rate: 32000, bits: 16, drive: 0.1, lpFreq: 14000, hpFreq: 30 },
    dc_aica: { label: "45.1MHZ → DREAMCAST AICA", rate: 44100, bits: 16, drive: 0.08, lpFreq: 18500, hpFreq: 25 },
    pc_engine_huc6280: { label: "7.16MHZ → HUC6280 5-BIT", rate: 28000, bits: 5, drive: 0.22, lpFreq: 12000, hpFreq: 45 },
    commodore_sid: { label: "0.985MHZ → MOS 6581 SID", rate: 24000, bits: 12, drive: 0.38, lpFreq: 6800, hpFreq: 45 },
    atari_pokey: { label: "1.79MHZ → ATARI POKEY", rate: 15700, bits: 4, drive: 0.36, lpFreq: 7400, hpFreq: 70 },
    arcade_ym2151: { label: "3.58MHZ → YAMAHA YM2151", rate: 32000, bits: 12, drive: 0.2, lpFreq: 14500, hpFreq: 35 },
    ngpc_t6w28: { label: "3.07MHZ → T6W28 STEREO PSG", rate: 19200, bits: 4, drive: 0.3, lpFreq: 9800, hpFreq: 70 },
    wonderswan_wsc: { label: "3.07MHZ → ASWAN WAVETABLE", rate: 24000, bits: 4, drive: 0.18, lpFreq: 12500, hpFreq: 50 },
    lynx_mikey: { label: "16MHZ → MIKEY LFSR", rate: 16000, bits: 4, drive: 0.34, lpFreq: 8200, hpFreq: 65 },
    famicom_vrc6: { label: "1.79MHZ → VRC6 + SAW", rate: 27965, bits: 4, drive: 0.28, lpFreq: 11500, hpFreq: 45 },
    atari_tia: { label: "3.58MHZ → TIA 2-CH", rate: 15700, bits: 4, drive: 0.38, lpFreq: 7000, hpFreq: 80 },
  };

  function bitcrushBuffer(audioBuffer, chipId, character = 0.5, clock = 0.5) {
    const profile = CHIP_PROFILES[chipId] || CHIP_PROFILES.snes_sdsp;
    if (chipId === "none" && character <= 0.01) return audioBuffer;

    const effectiveRate = Math.max(4000, profile.rate * (1 - clock * 0.45));
    const stepSize = Math.max(1, Math.round(audioBuffer.sampleRate / effectiveRate));
    const effectiveBits = Math.max(2, Math.round(profile.bits - character * 4));
    const levels = Math.pow(2, effectiveBits);
    const drive = 1 + profile.drive * (0.5 + character * 1.5);

    for (let ch = 0; ch < audioBuffer.numberOfChannels; ch++) {
      const data = audioBuffer.getChannelData(ch);
      let held = 0;
      for (let i = 0; i < data.length; i++) {
        if (i % stepSize === 0) {
          let s = Math.tanh(data[i] * drive);
          s = Math.round(((s + 1) * 0.5) * levels) / levels * 2 - 1;
          held = s;
        }
        data[i] = data[i] * (1 - character) + held * character;
      }
    }
    return audioBuffer;
  }

  function parseTrackerFx(fxCode, baseFreq, baseGain, bpm) {
    if (!fxCode || typeof fxCode !== "string") return { freq: baseFreq, gain: baseGain, delaySec: 0, arpSemis: null };
    const clean = fxCode.trim().toUpperCase();
    const cmd = clean[0];
    const x = parseInt(clean[1] || "0", 16) || 0;
    const y = parseInt(clean[2] || "0", 16) || 0;
    const xy = (x << 4) | y;

    switch (cmd) {
      case "0": // Arpeggio 0xy
        return { freq: baseFreq, gain: baseGain, delaySec: 0, arpSemis: [0, x, y] };
      case "1": // Pitch slide up 1xx
        return { freq: baseFreq * Math.pow(2, (xy * 0.15) / 12), gain: baseGain, delaySec: 0, arpSemis: null };
      case "2": // Pitch slide down 2xx
        return { freq: baseFreq * Math.pow(2, -(xy * 0.15) / 12), gain: baseGain, delaySec: 0, arpSemis: null };
      case "C": // Set volume Cxx (00-40 hex)
        return { freq: baseFreq, gain: Math.min(1, Math.max(0, xy / 64)), delaySec: 0, arpSemis: null };
      case "E": // Note delay EDx
        if (x === 0xD) {
          const stepSec = 60 / (bpm || 120) / 4;
          return { freq: baseFreq, gain: baseGain, delaySec: (y / 16) * stepSec, arpSemis: null };
        }
        return { freq: baseFreq, gain: baseGain, delaySec: 0, arpSemis: null };
      default:
        return { freq: baseFreq, gain: baseGain, delaySec: 0, arpSemis: null };
    }
  }

  function encodeWav16(audioBuffer, targetRate) {
    const rate = targetRate || audioBuffer.sampleRate;
    const numChannels = audioBuffer.numberOfChannels;
    const length = audioBuffer.length;
    const bytesPerSample = 2;
    const blockAlign = numChannels * bytesPerSample;
    const dataSize = length * blockAlign;
    const buffer = new ArrayBuffer(44 + dataSize);
    const view = new DataView(buffer);

    function writeStr(offset, str) {
      for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
    }

    writeStr(0, "RIFF");
    view.setUint32(4, 36 + dataSize, true);
    writeStr(8, "WAVE");
    writeStr(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true); // PCM
    view.setUint16(22, numChannels, true);
    view.setUint32(24, rate, true);
    view.setUint32(28, rate * blockAlign, true);
    view.setUint16(32, blockAlign, true);
    view.setUint16(34, 16, true);
    writeStr(36, "data");
    view.setUint32(40, dataSize, true);

    let offset = 44;
    for (let i = 0; i < length; i++) {
      for (let ch = 0; ch < numChannels; ch++) {
        const sample = Math.max(-1, Math.min(1, audioBuffer.getChannelData(ch)[i]));
        view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
        offset += 2;
      }
    }
    return new Uint8Array(buffer);
  }

  function exportDreamcastKosHeader(wavBytes, symbolName = "chiptune_sfx") {
    const hex = Array.from(wavBytes)
      .map((b, idx) => (idx % 16 === 0 ? "\n  " : "") + "0x" + b.toString(16).padStart(2, "0"))
      .join(", ");
    return `/* Generated by Chiptune Studio by LUDUS — Dreamcast KOS AICA PCM/WAV */\n#ifndef ${symbolName.toUpperCase()}_H\n#define ${symbolName.toUpperCase()}_H\n#include <stdint.h>\n\nconst uint32_t ${symbolName}_len = ${wavBytes.length};\nconst uint8_t __attribute__((aligned(32))) ${symbolName}_wav[] = {${hex}\n};\n\n#endif\n`;
  }

  function exportGameBoyHeader(tracks = [], symbolName = "gb_chiptune") {
    const rows = tracks.slice(0, 4).map((t, ch) => {
      const steps = (t.steps || []).slice(0, 32).map((s) => (s ? 1 : 0)).join(", ");
      return `  { ${steps} } /* CH${ch + 1}: ${t.name || "VOICE"} */`;
    });
    return `/* Generated by Chiptune Studio by LUDUS — Game Boy LR35902 / GBDK-2020 */\n#ifndef ${symbolName.toUpperCase()}_H\n#define ${symbolName.toUpperCase()}_H\n#include <stdint.h>\n\nconst uint8_t ${symbolName}_pattern[4][32] = {\n${rows.join(",\n")}\n};\n\n#endif\n`;
  }

  function downloadFile(filename, data, mime = "application/octet-stream") {
    const blob = data instanceof Blob ? data : new Blob([data], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  window.ChiptuneHardwareBridge = {
    CHIP_PROFILES,
    bitcrushBuffer,
    parseTrackerFx,
    encodeWav16,
    exportDreamcastKosHeader,
    exportGameBoyHeader,
    downloadFile,
  };
})();
