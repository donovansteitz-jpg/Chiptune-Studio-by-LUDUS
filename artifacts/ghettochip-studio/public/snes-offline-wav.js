/*
 * Offline S-DSP song renderer for Chiptune Studio.
 *
 * Uses the same S-DSP WebAssembly core (spc-runtime.js), BRR encoder, sample
 * setup, voice routing and register writes as live playback. Runs two
 * eight-voice buses to match the live pool, then writes 44.1 kHz 16-bit
 * stereo WAV bytes. Runs in the browser and in Node (with a runtime adapter).
 */
(function (root, factory) {
    if (typeof module === "object" && module.exports) {
        module.exports = factory();
    } else {
        root.SnesOfflineWav = factory();
    }
})(typeof self !== "undefined" ? self : this, function () {
    "use strict";

    const SPC_DSP = Object.freeze({
        MVOLL: 0x0c,
        MVOLR: 0x1c,
        EVOLL: 0x2c,
        EVOLR: 0x3c,
        KON: 0x4c,
        KOFF: 0x5c,
        DIR: 0x4d,
        EFB: 0x0d,
        PMON: 0x1d,
        NON: 0x2d,
        EON: 0x3d,
        ESA: 0x5d,
        EDL: 0x6d,
        FLG: 0x6c,
        voice(index) {
            return index * 0x10;
        },
    });

    function encodePcm16Wav(samples, sampleRate = 44100) {
        const frames = Math.max(1, Math.floor(samples.length / 2));
        const bytes = new Uint8Array(44 + frames * 4);
        const view = new DataView(bytes.buffer);
        const text = (offset, value) => {
            for (let i = 0; i < value.length; i += 1) {
                bytes[offset + i] = value.charCodeAt(i);
            }
        };
        text(0, "RIFF");
        view.setUint32(4, bytes.length - 8, true);
        text(8, "WAVE");
        text(12, "fmt ");
        view.setUint32(16, 16, true);
        view.setUint16(20, 1, true);
        view.setUint16(22, 2, true);
        view.setUint32(24, sampleRate, true);
        view.setUint32(28, sampleRate * 4, true);
        view.setUint16(32, 4, true);
        view.setUint16(34, 16, true);
        text(36, "data");
        view.setUint32(40, frames * 4, true);
        for (let i = 0; i < frames * 2; i += 1) {
            const v = Math.max(-1, Math.min(1, samples[i]));
            view.setInt16(
                44 + i * 2,
                v < 0 ? Math.round(v * 32768) : Math.round(v * 32767),
                true,
            );
        }
        return bytes;
    }

            // ---- Offline S-DSP song renderer --------------------------------
            // Uses the same S-DSP WebAssembly core, BRR encoder, sample setup,
            // voice routing and register writes as live playback. Runs two
            // eight-voice buses to match the live pool, then writes 44.1 kHz
            // 16-bit stereo WAV bytes.
            function snesOfflineEncodeBrr(pcm, loop) {
                const frames = Math.max(16, Math.ceil(pcm.length / 16) * 16);
                const encoded = new Uint8Array((frames / 16) * 9);
                for (let block = 0; block < frames / 16; block += 1) {
                    const start = block * 16;
                    let peak = 1;
                    for (let index = 0; index < 16; index += 1) {
                        peak = Math.max(
                            peak,
                            Math.abs(Math.round((pcm[start + index] || 0) * 16384)),
                        );
                    }
                    let range = 0;
                    while (range < 12 && peak > 7 * (1 << range)) range += 1;
                    const offset = block * 9;
                    encoded[offset] =
                        (range << 4) |
                        (block === frames / 16 - 1 ? (loop ? 0x03 : 0x01) : 0);
                    for (let pair = 0; pair < 8; pair += 1) {
                        const first = Math.max(
                            -8,
                            Math.min(
                                7,
                                Math.round(
                                    ((pcm[start + pair * 2] || 0) * 16384) /
                                        (1 << range),
                                ),
                            ),
                        );
                        const second = Math.max(
                            -8,
                            Math.min(
                                7,
                                Math.round(
                                    ((pcm[start + pair * 2 + 1] || 0) * 16384) /
                                        (1 << range),
                                ),
                            ),
                        );
                        encoded[offset + 1 + pair] =
                            ((first & 0x0f) << 4) | (second & 0x0f);
                    }
                }
                return encoded;
            }

            function snesOfflineResample(source, outputFrames) {
                const sourceFrames = Math.max(1, source.length / 2);
                const output = new Float32Array(outputFrames * 2);
                for (let frame = 0; frame < outputFrames; frame += 1) {
                    const position = (frame * (sourceFrames - 1)) / Math.max(1, outputFrames - 1);
                    const lower = Math.floor(position);
                    const upper = Math.min(sourceFrames - 1, lower + 1);
                    const blend = position - lower;
                    output[frame * 2] = source[lower * 2] * (1 - blend) + source[upper * 2] * blend;
                    output[frame * 2 + 1] =
                        source[lower * 2 + 1] * (1 - blend) + source[upper * 2 + 1] * blend;
                }
                return output;
            }

            function snesOfflineInstallSample(bus, key, pcm, loop) {
                if (bus.sampleSlots.has(key)) return bus.sampleSlots.get(key);
                if (bus.nextSlot >= 0xff) {
                    throw new Error("All 255 SPC sample slots are in use.");
                }
                const encoded = snesOfflineEncodeBrr(pcm, loop);
                if (bus.nextSampleAddress + encoded.length >= 0xd000) {
                    throw new Error("Sample cannot fit in S-DSP APU RAM.");
                }
                const slot = bus.nextSlot++;
                const address = bus.nextSampleAddress;
                bus.runtime.writeRam(address, encoded);
                bus.runtime.writeRam(
                    bus.directoryAddress + slot * 4,
                    new Uint8Array([
                        address & 0xff,
                        (address >> 8) & 0xff,
                        address & 0xff,
                        (address >> 8) & 0xff,
                    ]),
                );
                bus.nextSampleAddress += encoded.length;
                bus.sampleSlots.set(key, slot);
                return slot;
            }

            function snesOfflineEffects(pcm, fx, deps) {
                const retro = deps.retroProcessors
                    ? deps.retroProcessors.renderRetroPcm(pcm, fx?.retro || {})
                    : pcm;
                return deps.vstiDsp
                    ? deps.vstiDsp.renderVstiPcm(retro, fx?.vsti || {})
                    : retro;
            }

            function snesOfflineSampleFor(bus, note, deps) {
                const fx = note.fx && typeof note.fx === "object" ? note.fx : {};
                const fxKey = JSON.stringify({ retro: fx.retro || {}, vsti: fx.vsti || {} });
                if (note.dacPcm && note.dacPcm.data && note.dacPcm.data.length) {
                    const data = note.dacPcm.data;
                    const rate = Number(note.dacPcm.rate) || 22050;
                    const cacheKey = `custom:${note.trackId}|${data.length}|${rate}|${fxKey}`;
                    if (bus.sampleSlots.has(cacheKey)) return bus.sampleSlots.get(cacheKey);
                    const frames = Math.max(16, Math.ceil((data.length / rate) * 32000));
                    const pcm = new Float32Array(frames);
                    for (let frame = 0; frame < frames; frame += 1) {
                        const index = Math.min(
                            data.length - 1,
                            Math.floor((frame / frames) * data.length),
                        );
                        pcm[frame] = data[index] || 0;
                    }
                    return snesOfflineInstallSample(
                        bus,
                        cacheKey,
                        snesOfflineEffects(pcm, fx, deps),
                        false,
                    );
                }
                const key = note.soundId || note.trackId || "lead";
                const cacheKey = `builtin:${key}|${fxKey}`;
                if (bus.sampleSlots.has(cacheKey)) return bus.sampleSlots.get(cacheKey);
                let rendered = deps.patchBank
                    ? deps.patchBank.render(key, 32000, 0)
                    : new Float32Array([0, 0.35, -0.28, 0.1, 0]);
                const maxFrames = 6144;
                if (rendered.length > maxFrames) {
                    const compact = rendered.slice(0, maxFrames);
                    const fadeFrames = 256;
                    for (let frame = 0; frame < fadeFrames; frame += 1) {
                        const index = compact.length - fadeFrames + frame;
                        compact[index] *= 1 - frame / fadeFrames;
                    }
                    rendered = compact;
                }
                const loopBuiltin = ["bass", "lead", "bell", "pad"].includes(note.kind);
                return snesOfflineInstallSample(
                    bus,
                    cacheKey,
                    snesOfflineEffects(rendered, fx, deps),
                    loopBuiltin,
                );
            }

            async function renderSnesSongWav(notesInput, secondsInput, options = {}) {
                const host = typeof window !== "undefined" ? window : {};
                const deps = {
                    SpcDspRuntime: options.SpcDspRuntime || host.SpcDspRuntime,
                    patchBank: options.patchBank || host.GhettochipPatchBank,
                    retroProcessors:
                        options.retroProcessors || host.GhettochipRetroProcessors,
                    vstiDsp: options.vstiDsp || host.GhettochipVstiDsp,
                };
                const tracks = Array.isArray(options.tracks) ? options.tracks : [];
                const spcSettings = options.spc && typeof options.spc === "object" ? options.spc : {};
                if (typeof deps.SpcDspRuntime !== "function") {
                    throw new Error("The S-DSP runtime loader is missing.");
                }
                const notes = Array.isArray(notesInput) ? notesInput : [];
                const busCount = 2;
                const dspRate = 32000;
                const settings = {
                    master: options.master ?? spcSettings.master ?? 0.85,
                    echo: options.echo ?? spcSettings.echo ?? 0.2,
                    adsr: options.adsr ?? spcSettings.adsr ?? 4,
                };
                const buses = [];
                try {
                    for (let index = 0; index < busCount; index += 1) {
                        const runtime = new deps.SpcDspRuntime();
                        await runtime.initialize();
                        runtime.reset();
                        const bus = {
                            runtime,
                            sampleSlots: new Map(),
                            nextSlot: 0,
                            nextSampleAddress: 0x0600,
                            directoryAddress: 0x0200,
                            echoMask: 0,
                            noiseMask: 0,
                            pitchModMask: 0,
                            konBits: 0,
                            koffBits: 0,
                            konClearAt: 0,
                            koffClearAt: 0,
                        };
                        const master = Math.round(
                            Math.max(0, Math.min(1, Number(settings.master))) * 0x7f,
                        );
                        const echo = Math.round(
                            Math.max(0, Math.min(0.75, Number(settings.echo))) * 0x7f,
                        );
                        runtime.writeDsp(SPC_DSP.DIR, bus.directoryAddress >> 8);
                        runtime.writeDsp(SPC_DSP.MVOLL, master);
                        runtime.writeDsp(SPC_DSP.MVOLR, master);
                        runtime.writeDsp(SPC_DSP.ESA, 0xd0);
                        runtime.writeDsp(SPC_DSP.EDL, echo ? 1 : 0);
                        runtime.writeDsp(SPC_DSP.EFB, echo);
                        runtime.writeDsp(SPC_DSP.EVOLL, echo);
                        runtime.writeDsp(SPC_DSP.EVOLR, echo);
                        runtime.writeDsp(SPC_DSP.EON, 0);
                        runtime.writeDsp(SPC_DSP.NON, 0);
                        runtime.writeDsp(SPC_DSP.PMON, 0);
                        runtime.writeDsp(SPC_DSP.FLG, 0);
                        [0, 0, 0, 0, 0x7f, 0, 0, 0].forEach((value, voiceIndex) =>
                            runtime.writeDsp(0x0f + voiceIndex * 0x10, value),
                        );
                        buses.push(bus);
                    }
                    const targetFor = (note) => {
                        const trackList = tracks;
                        const trackIndex = trackList.findIndex((track) => track.id === note.trackId);
                        if (trackIndex >= 0) {
                            return {
                                bus: trackIndex % busCount,
                                voice: Math.floor(trackIndex / busCount) % 8,
                            };
                        }
                        const hash = [...String(note.trackId || note.soundId || "lead")].reduce(
                            (sum, char) => sum + char.charCodeAt(0),
                            0,
                        );
                        return { bus: hash % busCount, voice: 0 };
                    };
                    const events = [];
                    let maxEnd = 0;
                    for (const note of notes) {
                        if (!note) continue;
                        const at = Math.max(0, Number(note.at) || 0);
                        const duration = Math.max(0.045, Number(note.duration) || 0.22);
                        const target = targetFor(note);
                        events.push(
                            { type: "note-on", at, target, note },
                            { type: "note-off", at: at + duration, bus: target.bus, voice: target.voice },
                        );
                        maxEnd = Math.max(maxEnd, at + duration);
                    }
                    events.sort((a, b) => a.at - b.at);
                    const applyEvent = (event) => {
                        const bus = buses[event.bus ?? event.target?.bus];
                        if (!bus) return;
                        const runtime = bus.runtime;
                        if (event.type === "note-off") {
                            bus.koffBits |= 1 << event.voice;
                            bus.koffClearAt = Math.max(bus.koffClearAt, event.at + 0.002);
                            runtime.writeDsp(SPC_DSP.KOFF, bus.koffBits);
                            return;
                        }
                        const note = event.note;
                        const voice = event.target.voice;
                        let slot;
                        try {
                            slot = snesOfflineSampleFor(bus, note, deps);
                        } catch (error) {
                            console.warn("S-DSP offline sample setup:", error);
                            return;
                        }
                        const base = SPC_DSP.voice(voice);
                        const fx = note.fx && typeof note.fx === "object" ? note.fx : {};
                        const bit = 1 << voice;
                        bus.echoMask =
                            Number(fx.echo || 0) > 0 ? bus.echoMask | bit : bus.echoMask & ~bit;
                        bus.noiseMask =
                            Number(fx.noise || 0) > 0 ? bus.noiseMask | bit : bus.noiseMask & ~bit;
                        bus.pitchModMask =
                            Number(fx.pitchMod || 0) > 0
                                ? bus.pitchModMask | bit
                                : bus.pitchModMask & ~bit;
                        runtime.writeDsp(SPC_DSP.EON, settings.echo > 0 ? bus.echoMask : 0);
                        runtime.writeDsp(SPC_DSP.NON, bus.noiseMask);
                        runtime.writeDsp(SPC_DSP.PMON, bus.pitchModMask);
                        runtime.writeDsp(
                            SPC_DSP.FLG,
                            bus.noiseMask
                                ? Math.round(
                                      Math.max(0, Math.min(1, Number(fx.noise || 0))) * 31,
                                  )
                                : 0,
                        );
                        const mixVolume = Math.max(0, Math.min(1, Number(note.volume ?? 0.7)));
                        const pan = Math.max(-1, Math.min(1, Number(note.pan) || 0));
                        const left = Math.round(
                            0x7f * mixVolume * (pan > 0 ? 1 - pan : 1),
                        );
                        const right = Math.round(
                            0x7f * mixVolume * (pan < 0 ? 1 + pan : 1),
                        );
                        const pitchValue = note.dacPcm
                            ? Number(note.dacPitch) || 1
                            : Number(note.pitchRatio) > 0
                              ? Number(note.pitchRatio)
                              : 1;
                        const pitch = Math.max(
                            1,
                            Math.min(0x3fff, Math.round(0x1000 * pitchValue)),
                        );
                        runtime.writeDsp(base + 0x00, left);
                        runtime.writeDsp(base + 0x01, right);
                        runtime.writeDsp(base + 0x02, pitch & 0xff);
                        runtime.writeDsp(base + 0x03, (pitch >> 8) & 0x3f);
                        runtime.writeDsp(base + 0x04, slot);
                        runtime.writeDsp(base + 0x05, 0x80 | (settings.adsr << 4) | 0x0f);
                        runtime.writeDsp(base + 0x06, 0x8c);
                        runtime.writeDsp(base + 0x07, 0);
                        bus.konBits |= bit;
                        bus.konClearAt = Math.max(bus.konClearAt, event.at + 0.002);
                        runtime.writeDsp(SPC_DSP.KON, bus.konBits);
                    };
                    const seconds = Math.max(Number(secondsInput) || 0, maxEnd + 0.2, 0.15);
                    const frames = Math.ceil(seconds * dspRate);
                    const mix = new Float32Array(frames * 2);
                    let cursor = 0;
                    let index = 0;
                    while (cursor < frames) {
                        while (
                            index < events.length &&
                            Math.round(events[index].at * dspRate) <= cursor
                        ) {
                            applyEvent(events[index]);
                            index += 1;
                        }
                        const nextFrame =
                            index < events.length
                                ? Math.min(
                                      frames,
                                      Math.max(cursor + 1, Math.round(events[index].at * dspRate)),
                                  )
                                : frames;
                        const latched = buses.some((bus) => bus.konBits || bus.koffBits);
                        const count = latched ? 1 : Math.max(1, nextFrame - cursor);
                        for (const bus of buses) {
                            const pcm = bus.runtime.runFrames(count);
                            for (let i = 0; i < count * 2 && i < pcm.length; i += 1) {
                                mix[cursor * 2 + i] += pcm[i];
                            }
                        }
                        cursor += count;
                        // Hold KON/KOFF for 2 ms, like a hardware key latch,
                        // so the voice can start and close note-ons batch.
                        for (const bus of buses) {
                            if (
                                bus.konBits &&
                                cursor >= Math.round(bus.konClearAt * dspRate)
                            ) {
                                bus.runtime.writeDsp(SPC_DSP.KON, 0);
                                bus.konBits = 0;
                            }
                            if (
                                bus.koffBits &&
                                cursor >= Math.round(bus.koffClearAt * dspRate)
                            ) {
                                bus.runtime.writeDsp(SPC_DSP.KOFF, 0);
                                bus.koffBits = 0;
                            }
                        }
                    }
                    const targetRate = Math.max(
                        8000,
                        Math.min(96000, Number(options.sampleRate) || 44100),
                    );
                    const finalMix =
                        targetRate === dspRate
                            ? mix
                            : snesOfflineResample(
                                  mix,
                                  Math.max(1, Math.ceil((frames * targetRate) / dspRate)),
                              );
                    for (let i = 0; i < finalMix.length; i += 1) {
                        finalMix[i] = Math.max(-1, Math.min(1, finalMix[i]));
                    }
                    return encodePcm16Wav(finalMix, targetRate);
                } finally {
                    buses.forEach((bus) => {
                        try {
                            bus.runtime.dispose();
                        } catch (error) {
                            // Ignore cleanup errors from a failed render.
                        }
                    });
                }
            }

    return {
        SPC_DSP,
        encodePcm16Wav,
        renderSongWav: renderSnesSongWav,
    };
});
