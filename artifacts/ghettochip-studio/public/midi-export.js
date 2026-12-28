(function (global) {
    "use strict";

    // Standard MIDI File (format 1) writer for the studio. Notes carry chip
    // expression values: modulation becomes CC1 (mod wheel), bendCents becomes
    // a +/-200 cent pitch bend, and sustain:true holds CC64 down for one extra
    // note length before the pedal releases.

    function clamp(value, min, max) {
        return Math.max(min, Math.min(max, value));
    }

    function clampInt(value, min, max, fallback = min) {
        const number = Number(value);
        if (!Number.isFinite(number)) return fallback;
        return clamp(Math.round(number), min, max);
    }

    function freqToMidi(freq) {
        const hz = Number(freq);
        if (!(hz > 0) || !Number.isFinite(hz)) return 69;
        return 69 + 12 * Math.log2(hz / 440);
    }

    function midiToFreq(note) {
        const number = Number(note);
        if (!Number.isFinite(number)) return 440;
        return 440 * Math.pow(2, (number - 69) / 12);
    }

    function utf8Bytes(text) {
        const source = String(text == null ? "" : text);
        const out = [];
        for (let i = 0; i < source.length; i += 1) {
            let code = source.charCodeAt(i);
            if (code >= 0xd800 && code <= 0xdbff && i + 1 < source.length) {
                const next = source.charCodeAt(i + 1);
                if (next >= 0xdc00 && next <= 0xdfff) {
                    code =
                        0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
                    i += 1;
                }
            }
            if (code < 0x80) {
                out.push(code);
            } else if (code < 0x800) {
                out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
            } else if (code < 0x10000) {
                out.push(
                    0xe0 | (code >> 12),
                    0x80 | ((code >> 6) & 0x3f),
                    0x80 | (code & 0x3f),
                );
            } else {
                out.push(
                    0xf0 | (code >> 18),
                    0x80 | ((code >> 12) & 0x3f),
                    0x80 | ((code >> 6) & 0x3f),
                    0x80 | (code & 0x3f),
                );
            }
        }
        return out;
    }

    function encodeVarLen(value) {
        let n = Math.max(0, Math.floor(Number(value) || 0));
        const bytes = [n & 0x7f];
        n = Math.floor(n / 128);
        while (n > 0) {
            bytes.unshift((n & 0x7f) | 0x80);
            n = Math.floor(n / 128);
        }
        return bytes;
    }

    function byteString(text) {
        return utf8Bytes(text);
    }

    function buildTempoMap(bpm, tempoEvents, division) {
        const defaultBpm = clamp(Number(bpm) || 120, 1, 1000);
        const map = new Map();
        map.set(0, defaultBpm);
        for (const event of tempoEvents || []) {
            if (!event) continue;
            const at = Number(event.at);
            const tempo = Number(event.bpm);
            if (!Number.isFinite(at) || !(tempo > 0)) continue;
            map.set(Math.max(0, at), clamp(tempo, 1, 1000));
        }
        const events = [...map.entries()]
            .map(([at, value]) => ({ at, bpm: value }))
            .sort((a, b) => a.at - b.at);
        if (!events.length || events[0].at !== 0) {
            events.unshift({ at: 0, bpm: defaultBpm });
        }
        const tickAt = (seconds) => {
            const target = Math.max(0, Number(seconds) || 0);
            let tick = 0;
            for (let i = 0; i < events.length; i += 1) {
                const current = events[i];
                const nextAt = i + 1 < events.length ? events[i + 1].at : Infinity;
                if (target <= nextAt) {
                    return tick + ((target - current.at) * current.bpm * division) / 60;
                }
                tick += ((nextAt - current.at) * current.bpm * division) / 60;
            }
            return Math.round(tick);
        };
        return { events, tickAt };
    }

    function buildTrackChunk(events) {
        // events: [{ tick, priority, order, bytes }] or { meta }
        const sorted = [...events].sort((a, b) => {
            if (a.tick !== b.tick) return a.tick - b.tick;
            if (a.priority !== b.priority) return a.priority - b.priority;
            return a.order - b.order;
        });
        const body = [];
        let lastTick = 0;
        for (const event of sorted) {
            const tick = Math.max(lastTick, Math.round(event.tick));
            body.push(...encodeVarLen(tick - lastTick));
            body.push(...event.bytes);
            lastTick = tick;
        }
        body.push(...encodeVarLen(0), 0xff, 0x2f, 0x00);
        const header = [
            0x4d,
            0x54,
            0x72,
            0x6b,
            (body.length >>> 24) & 0xff,
            (body.length >>> 16) & 0xff,
            (body.length >>> 8) & 0xff,
            body.length & 0xff,
        ];
        return new Uint8Array([...header, ...body]);
    }

    function buildMidiFile(options = {}) {
        const bpm = Number(options.bpm) || 120;
        const division = clampInt(options.division, 1, 0x7fff, 480);
        const tempo = buildTempoMap(bpm, options.tempoEvents, division);
        const trackDefs = Array.isArray(options.tracks) ? options.tracks : [];
        const sourceNotes = Array.isArray(options.notes) ? options.notes : [];
        const tickAt = tempo.tickAt;

        // Conductor track.
        const conductor = [];
        let order = 0;
        conductor.push({
            tick: 0,
            priority: 0,
            order: order++,
            bytes: [0xff, 0x58, 0x04, 0x04, 0x02, 0x18, 0x08],
        });
        if (options.title) {
            const data = byteString(options.title);
            conductor.push({
                tick: 0,
                priority: 1,
                order: order++,
                bytes: [0xff, 0x03, ...encodeVarLen(data.length), ...data],
            });
        }
        for (const event of tempo.events) {
            const microseconds = Math.round(60000000 / event.bpm);
            const us = clamp(microseconds, 1, 0xffffff);
            conductor.push({
                tick: tickAt(event.at),
                priority: 2,
                order: order++,
                bytes: [
                    0xff,
                    0x51,
                    0x03,
                    (us >> 16) & 0xff,
                    (us >> 8) & 0xff,
                    us & 0xff,
                ],
            });
        }

        const chunks = [buildTrackChunk(conductor)];
        for (let trackIndex = 0; trackIndex < trackDefs.length; trackIndex += 1) {
            const def = trackDefs[trackIndex] || {};
            const trackId = def.id;
            const isDrum = Boolean(def.drum) || def.channel === 9;
            const channel = clampInt(
                def.channel === undefined ? (isDrum ? 9 : 0) : def.channel,
                0,
                15,
                0,
            );
            const events = [];
            let trackOrder = 0;
            const name = String(def.name || trackId || `Track ${trackIndex + 1}`);
            const nameData = byteString(name);
            events.push({
                tick: 0,
                priority: 0,
                order: trackOrder++,
                bytes: [0xff, 0x03, ...encodeVarLen(nameData.length), ...nameData],
            });
            if (def.program !== undefined && def.program !== null) {
                const program = clampInt(def.program, 0, 127, 0);
                events.push({
                    tick: 0,
                    priority: 1,
                    order: trackOrder++,
                    bytes: [0xc0 | channel, program],
                });
            }
            const volume = clampInt(
                (def.volume === undefined || def.volume === null
                    ? 1
                    : Number(def.volume)) * 127,
                0,
                127,
                def.volume === undefined || def.volume === null
                    ? 100
                    : clampInt(Number(def.volume) * 127, 0, 127, 100),
            );
            events.push({
                tick: 0,
                priority: 2,
                order: trackOrder++,
                bytes: [0xb0 | channel, 7, volume],
            });
            const pan = clampInt(
                ((clamp(Number(def.pan) || 0, -1, 1) + 1) / 2) * 127,
                0,
                127,
                64,
            );
            events.push({
                tick: 0,
                priority: 3,
                order: trackOrder++,
                bytes: [0xb0 | channel, 10, pan],
            });

            const trackNotes = sourceNotes.filter(
                (note) => note && note.trackId === trackId,
            );
            // Stable note ordering: sort by start time then original order.
            const orderedNotes = trackNotes
                .map((note, index) => ({ note, index }))
                .sort((a, b) => {
                    const atA = Math.max(0, Number(a.note.at) || 0);
                    const atB = Math.max(0, Number(b.note.at) || 0);
                    if (atA !== atB) return atA - atB;
                    return a.index - b.index;
                })
                .map((item) => item.note);
            for (const note of orderedNotes) {
                const at = Math.max(0, Number(note.at) || 0);
                const duration = Math.max(0, Number(note.duration) || 0);
                const startTick = Math.max(0, Math.round(tickAt(at)));
                let endTick = Math.max(0, Math.round(tickAt(at + duration)));
                if (endTick <= startTick) endTick = startTick + 1;
                const midi = clampInt(note.midi, 0, 127, 60);
                const velocity = clampInt(note.velocity, 1, 127, 100);
                const modulation = clamp(
                    note.modulation === undefined ? 1 : Number(note.modulation),
                    0,
                    1,
                );
                const modValue = clampInt(
                    (Number.isFinite(modulation) ? modulation : 1) * 127,
                    0,
                    127,
                    127,
                );
                const bendCents = clamp(Number(note.bendCents) || 0, -200, 200);
                const bendValue = clampInt(
                    8192 + (bendCents / 200) * 8192,
                    0,
                    16383,
                    8192,
                );
                events.push({
                    tick: startTick,
                    priority: 10,
                    order: trackOrder++,
                    bytes: [0xb0 | channel, 1, modValue],
                });
                events.push({
                    tick: startTick,
                    priority: 10,
                    order: trackOrder++,
                    bytes: [
                        0xe0 | channel,
                        bendValue & 0x7f,
                        (bendValue >> 7) & 0x7f,
                    ],
                });
                const zeroLength = endTick === startTick;
                if (endTick > startTick) {
                    events.push({
                        tick: endTick,
                        priority: 5,
                        order: trackOrder++,
                        bytes: [0x80 | channel, midi, 0],
                    });
                }
                if (note.sustain) {
                    events.push({
                        tick: startTick,
                        priority: 11,
                        order: trackOrder++,
                        bytes: [0xb0 | channel, 64, 127],
                    });
                }
                events.push({
                    tick: startTick,
                    priority: 20,
                    order: trackOrder++,
                    bytes: [0x90 | channel, midi, velocity],
                });
                if (zeroLength) {
                    events.push({
                        tick: startTick,
                        priority: 35,
                        order: trackOrder++,
                        bytes: [0x80 | channel, midi, 0],
                    });
                }
                if (note.sustain) {
                    // Hold the pedal one extra note length beyond note off.
                    const sustainEnd = Math.max(
                        endTick + 1,
                        Math.round(tickAt(at + Math.max(duration, 0) * 2)),
                    );
                    events.push({
                        tick: sustainEnd,
                        priority: 40,
                        order: trackOrder++,
                        bytes: [0xb0 | channel, 64, 0],
                    });
                }
            }
            chunks.push(buildTrackChunk(events));
        }

        const header = new Uint8Array(14);
        header[0] = 0x4d;
        header[1] = 0x54;
        header[2] = 0x68;
        header[3] = 0x64;
        header[4] = 0;
        header[5] = 0;
        header[6] = 0;
        header[7] = 6;
        header[8] = 0;
        header[9] = 1;
        header[10] = (chunks.length >> 8) & 0xff;
        header[11] = chunks.length & 0xff;
        header[12] = (division >> 8) & 0xff;
        header[13] = division & 0xff;
        const total = header.length + chunks.reduce((sum, c) => sum + c.length, 0);
        const file = new Uint8Array(total);
        file.set(header, 0);
        let offset = header.length;
        for (const chunk of chunks) {
            file.set(chunk, offset);
            offset += chunk.length;
        }
        return file;
    }

    const api = {
        buildMidiFile,
        freqToMidi,
        midiToFreq,
    };
    global.GhettochipMidiExport = api;
    if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
