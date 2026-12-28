/* Plain Node checks for the Standard MIDI File writer (midi-export.js). */
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");

// The package is ESM ("type": "module"), so copy the UMD files to temporary
// .cjs paths before requiring them.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "chiptune-midi-export-"));
const exportCopy = path.join(tmp, "midi-export.cjs");
const importCopy = path.join(tmp, "midi-import.cjs");
fs.copyFileSync(path.join(__dirname, "../public/midi-export.js"), exportCopy);
fs.copyFileSync(path.join(__dirname, "../public/midi-import.js"), importCopy);
const Export = require(exportCopy);
const Import = require(importCopy);

let passed = 0;
const failures = [];
function check(name, ok, detail) {
    if (ok) {
        passed += 1;
        console.log("PASS " + name);
    } else {
        failures.push(name);
        console.log(
            "FAIL " + name + (detail === undefined ? "" : " -> " + JSON.stringify(detail)),
        );
    }
}

// Small independent SMF reader so header, meta and track-end checks do not
// depend on the importer.
function parseRaw(bytes) {
    const text = (offset, length) =>
        String.fromCharCode(...bytes.subarray(offset, offset + length));
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let pos = 0;
    const u16 = () => {
        const value = view.getUint16(pos);
        pos += 2;
        return value;
    };
    const u32 = () => {
        const value = view.getUint32(pos);
        pos += 4;
        return value;
    };
    const vlq = () => {
        let value = 0;
        for (let i = 0; i < 4; i += 1) {
            const byte = bytes[pos++];
            value = (value << 7) | (byte & 0x7f);
            if (!(byte & 0x80)) return value;
        }
        throw new Error("bad vlq");
    };
    pos = 4;
    const header = {
        magic: text(0, 4),
        length: u32(),
        format: u16(),
        ntrks: u16(),
        division: u16(),
    };
    pos = 8 + header.length;
    const tracks = [];
    for (let t = 0; t < header.ntrks; t += 1) {
        const trackMagic = text(pos, 4);
        pos += 4;
        const trackLength = u32();
        const end = pos + trackLength;
        let tick = 0;
        let running = 0;
        const events = [];
        while (pos < end) {
            tick += vlq();
            let status = bytes[pos++];
            if (status < 0x80) {
                pos -= 1;
                status = running;
            } else if (status < 0xf0) {
                running = status;
            }
            if (status === 0xff) {
                const type = bytes[pos++];
                const length = vlq();
                const data = Array.from(bytes.subarray(pos, pos + length));
                pos += length;
                events.push({ tick, meta: true, type, data });
                continue;
            }
            if (status === 0xf0 || status === 0xf7) {
                const length = vlq();
                pos += length;
                continue;
            }
            const command = status & 0xf0;
            const channel = status & 0x0f;
            const dataLength = command === 0xc0 || command === 0xd0 ? 1 : 2;
            const data = Array.from(bytes.subarray(pos, pos + dataLength));
            pos += dataLength;
            events.push({ tick, meta: false, status, command, channel, data });
        }
        tracks.push({ magic: trackMagic, length: trackLength, events, endPos: end });
        pos = end;
    }
    return { header, tracks, consumed: pos, total: bytes.length };
}

const bytes = Export.buildMidiFile({
    bpm: 120,
    division: 480,
    title: "FM Test Song",
    tempoEvents: [
        { at: 0, bpm: 120 },
        { at: 2, bpm: 180 },
    ],
    tracks: [
        { id: "lead", name: "Lead", channel: 0, program: 81, volume: 0.8, pan: -0.5 },
        { id: "drums", name: "Drums", channel: 9, drum: true, volume: 1, pan: 0 },
        { id: "empty", name: "Empty Track", channel: 2 },
    ],
    notes: [
        { trackId: "lead", at: 0, duration: 0.5, midi: 69, velocity: 100, modulation: 0.4, bendCents: -75 },
        { trackId: "lead", at: 1, duration: 0.5, midi: 72.4, velocity: 200 },
        { trackId: "lead", at: 1.5, duration: 1.0, midi: 64.2, velocity: 90 },
        { trackId: "lead", at: 2, duration: 0.75, midi: 130, velocity: 110, modulation: 0.25, bendCents: 0 },
        { trackId: "lead", at: 4, duration: 0.5, midi: 60, velocity: 95, modulation: 0.5, bendCents: 20.5, sustain: true },
        { trackId: "drums", at: 0.25, duration: 0.1, midi: 36, velocity: 90, bendCents: 0 },
        { trackId: "drums", at: 0.5, duration: 0.1, midi: 38, velocity: 60, modulation: 0.2, bendCents: 0 },
        { trackId: "missing-track", at: 0, duration: 1, midi: 60, velocity: 100 },
    ],
});

check("module exposes buildMidiFile, freqToMidi, midiToFreq", typeof Export.buildMidiFile === "function" && typeof Export.freqToMidi === "function" && typeof Export.midiToFreq === "function");
check("freqToMidi(440) = 69 and midiToFreq(69) = 440", Math.abs(Export.freqToMidi(440) - 69) < 1e-9 && Math.abs(Export.midiToFreq(69) - 440) < 1e-9);
check("freq/midi helpers roundtrip fractional notes", Math.abs(Export.freqToMidi(Export.midiToFreq(60.37)) - 60.37) < 1e-9, Export.freqToMidi(Export.midiToFreq(60.37)));

const raw = parseRaw(bytes);
check("SMF header: MThd, format 1, 4 tracks (conductor + 3), division 480", raw.header.magic === "MThd" && raw.header.length === 6 && raw.header.format === 1 && raw.header.ntrks === 4 && raw.header.division === 480, raw.header);
check("raw parser consumes the whole file", raw.consumed === raw.total && raw.tracks.every((t) => t.magic === "MTrk" && t.length > 0), { consumed: raw.consumed, total: raw.total });
check("every track chunk ends with End of Track (FF 2F 00)", raw.tracks.every((track) => {
    const last = track.events[track.events.length - 1];
    return last && last.meta && last.type === 0x2f && last.data.length === 0;
}));

// Conductor track: time signature, title, tempo events at tick 0 and tick 1920.
const conductor = raw.tracks[0].events;
const timeSig = conductor.find((e) => e.meta && e.type === 0x58);
const titleMeta = conductor.find((e) => e.meta && e.type === 0x03);
const tempoMeta = conductor.filter((e) => e.meta && e.type === 0x51);
check("conductor has 4/4 time signature", Boolean(timeSig) && timeSig.data.join(",") === "4,2,24,8", timeSig && timeSig.data);
check("conductor carries UTF-8 title meta", Boolean(titleMeta) && String.fromCharCode(...titleMeta.data) === "FM Test Song" && titleMeta.tick === 0, titleMeta);
const tempoValue = (e) => (e.data[0] << 16) | (e.data[1] << 8) | e.data[2];
check("tempo meta at tick 0 is 120 BPM (500000 us)", tempoMeta.length >= 2 && tempoMeta[0].tick === 0 && tempoValue(tempoMeta[0]) === 500000, tempoMeta.map((e) => ({ tick: e.tick, us: tempoValue(e) })));
const tempo180 = tempoMeta.find((e) => e.tick === 1920);
check("tempo change at 2s lands on tick 1920 (333333 us = 180 BPM)", Boolean(tempo180) && Math.abs(tempoValue(tempo180) - 333333) <= 1, tempo180 && { tick: tempo180.tick, us: tempoValue(tempo180) });

// Music tracks have track-name meta and initial setup.
const leadRaw = raw.tracks[1].events;
check("lead track begins with name, program, CC7 volume and CC10 pan", (() => {
    const name = leadRaw.find((e) => e.meta && e.type === 0x03);
    const program = leadRaw.find((e) => !e.meta && e.command === 0xc0);
    const volume = leadRaw.find((e) => !e.meta && e.command === 0xb0 && e.data[0] === 7);
    const pan = leadRaw.find((e) => !e.meta && e.command === 0xb0 && e.data[0] === 10);
    return Boolean(name) && String.fromCharCode(...name.data) === "Lead" &&
        program && program.channel === 0 && program.data[0] === 81 &&
        volume && volume.data[1] === Math.round(0.8 * 127) &&
        pan && pan.data[1] === Math.round((-0.5 + 1) / 2 * 127);
})(), leadRaw.slice(0, 4));
const emptyTrack = raw.tracks[3].events;
check("empty track still has name meta, mixer setup and end of track, with no notes", emptyTrack[0].meta && emptyTrack[0].type === 0x03 && emptyTrack[emptyTrack.length - 1].meta && emptyTrack[emptyTrack.length - 1].type === 0x2f && !emptyTrack.some((e) => !e.meta && (e.command === 0x90 || e.command === 0x80)), emptyTrack);
check("missing-track note is ignored (no events on other tracks from it)", leadRaw.filter((e) => !e.meta && e.command === 0x90).length === 5 && raw.tracks[2].events.filter((e) => !e.meta && e.command === 0x90).length === 2, { lead: leadRaw.filter((e) => !e.meta && e.command === 0x90).length });

// Zero-length notes become one tick and stay valid.
const zeroBytes = Export.buildMidiFile({
    bpm: 120,
    tracks: [{ id: "a", name: "A", channel: 0 }],
    notes: [{ trackId: "a", at: 0.5, duration: 0, midi: 60, velocity: 0 }],
});
const zeroRaw = parseRaw(zeroBytes);
const zeroOn = zeroRaw.tracks[1].events.find((e) => !e.meta && e.command === 0x90);
const zeroOff = zeroRaw.tracks[1].events.find((e) => !e.meta && e.command === 0x80);
check("zero-length note becomes a 1-tick note with clamped velocity 1", Boolean(zeroOn) && Boolean(zeroOff) && zeroOn.tick === 480 && zeroOff.tick === 481 && zeroOn.data[1] === 1, { on: zeroOn, off: zeroOff });
check("empty note list still produces a valid file", (() => {
    const emptyBytes = Export.buildMidiFile({ tracks: [{ id: "x", name: "X" }], notes: [] });
    const parsed = parseRaw(emptyBytes);
    return parsed.header.ntrks === 2 && parsed.tracks.every((t) => {
        const last = t.events[t.events.length - 1];
        return last && last.meta && last.type === 0x2f;
    });
})());

// Importer round trip.
const midi = Import.parseMidiFile(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
check("importer sees format 1, 2 tracks with notes (empty track skipped), 480 division", midi.format === 1 && midi.division === 480 && midi.tracks.length === 2, { format: midi.format, division: midi.division, tracks: midi.tracks.map((t) => ({ name: t.name, channel: t.channel })) });
const leadTrack = midi.tracks.find((t) => t.channel === 0 && t.program === 81);
const drumTrack = midi.tracks.find((t) => t.channel === 9);
check("lead track parsed with 5 notes and name", Boolean(leadTrack) && leadTrack.name === "Lead" && leadTrack.notes.length === 5, leadTrack && { name: leadTrack.name, notes: leadTrack.notes.length });
check("drum track parsed on channel 9 with 2 notes and drum kit sound", Boolean(drumTrack) && drumTrack.notes.length === 2 && drumTrack.soundId === "gm_drums", drumTrack && { channel: drumTrack.channel, count: drumTrack.notes.length, soundId: drumTrack.soundId });

if (leadTrack) {
    const notes = [...leadTrack.notes].sort((a, b) => a.tick - b.tick);
    const n1 = notes.find((n) => n.tick === 0 && n.note === 69);
    check("note 1: tick 0, velocity 100, modulation 0.4, bend -75 cents", Boolean(n1) && n1.velocity === 100 && Math.abs(n1.modulation - 0.4) <= 1 / 127 + 1e-6 && Math.abs(n1.bendCents + 75) < 1, n1 && { mod: n1.modulation, bend: n1.bendCents, tick: n1.tick });
    const n2 = notes.find((n) => n.tick === 960 && n.note === 72);
    check("note 2: fractional midi 72.4 -> 72, velocity clamped 200 -> 127, default modulation 1", Boolean(n2) && n2.velocity === 127 && Math.abs(n2.modulation - 1) < 1e-6 && Math.abs(n2.bendCents) < 0.01 && n2.duration === 480, n2 && { note: n2.note, vel: n2.velocity, mod: n2.modulation, dur: n2.duration });
    const n3 = notes.find((n) => n.note === 127);
    check("note 3: midi 130 clamps to 127 and starts at tick 1920", Boolean(n3) && n3.tick === 1920 && n3.duration === 1080, n3 && { tick: n3.tick, dur: n3.duration, note: n3.note });
    const cross = notes.find((n) => n.note === 64);
    check("note crossing the 2s tempo change spans 1440..2640 (1200 ticks, not constant-tempo 960)", Boolean(cross) && cross.tick === 1440 && cross.duration === 1200, cross && { tick: cross.tick, dur: cross.duration });
    const sus = notes.find((n) => n.note === 60 && n.tick === 4800);
    check("sustain note keeps pedal to tick 6240 (duration 1440 vs written 720)", Boolean(sus) && sus.duration === 1440 && Math.abs(sus.modulation - 0.5) <= 1 / 127 + 1e-6 && Math.abs(sus.bendCents - 20.5) < 0.05, sus && { tick: sus.tick, dur: sus.duration, mod: sus.modulation, bend: sus.bendCents });
}
if (drumTrack) {
    const d1 = drumTrack.notes.find((n) => n.note === 36);
    const d2 = drumTrack.notes.find((n) => n.note === 38);
    check("drum notes at 0.25s/0.5s -> ticks 240/480 with modulation 0.2 on second", Boolean(d1) && Boolean(d2) && d1.tick === 240 && d1.duration === 96 && d2.tick === 480 && Math.abs(d2.modulation - 0.2) <= 1 / 127 + 1e-6, { d1, d2: d2 && { tick: d2.tick, mod: d2.modulation } });
}

// Parsed tempo map from the conductor track.
check("importer reads tempo events at ticks 0 and 1920 (120 then ~180 BPM)", midi.tempoEvents.length >= 2 && midi.tempoEvents[0].tick === 0 && Math.abs(midi.tempoEvents[0].bpm - 120) < 0.01 && midi.tempoEvents[1].tick === 1920 && Math.abs(midi.tempoEvents[1].bpm - 180) < 0.01, midi.tempoEvents.map((e) => ({ tick: e.tick, bpm: e.bpm })));
check("importer expression lists keep CC1 and bend events", Boolean(leadTrack) && leadTrack.expression.modulation.length === 5 && leadTrack.expression.pitchBend.length === 5, leadTrack && { cc1: leadTrack.expression.modulation.length, bend: leadTrack.expression.pitchBend.length });

fs.rmSync(tmp, { recursive: true, force: true });
console.log("\n" + passed + " passed, " + failures.length + " failed");
if (failures.length) {
    console.log("FAILED: " + failures.join("; "));
    process.exit(1);
}
