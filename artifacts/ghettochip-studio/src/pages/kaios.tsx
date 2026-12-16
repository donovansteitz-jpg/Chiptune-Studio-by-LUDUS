import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Check, Headphones, Music2, Volume2 } from "lucide-react";
import { Link } from "wouter";
import { BrandStamp } from "@/components/site-shell";

const tracks = ["KICK", "SNARE", "BASS", "LEAD"];
const initialPattern = [
  [true, false, false, false, true, false, false, false, true, false, false, false, true, false, false, false],
  [false, false, true, false, false, false, true, false, false, false, true, false, false, false, true, false],
  [true, false, false, true, false, false, true, false, true, false, false, true, false, false, true, false],
  [false, false, false, false, true, false, false, true, false, false, false, false, true, false, false, true],
];

function playTone(context: AudioContext, row: number, step: number) {
  const osc = context.createOscillator();
  const gain = context.createGain();
  const freq = row === 0 ? 74 : row === 1 ? 195 : row === 2 ? 82 : 330 + (step % 5) * 65;
  osc.type = row === 0 || row === 2 ? "square" : "triangle";
  osc.frequency.setValueAtTime(freq, context.currentTime);
  gain.gain.setValueAtTime(0.045, context.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 0.12);
  osc.connect(gain);
  gain.connect(context.destination);
  osc.start();
  osc.stop(context.currentTime + 0.13);
}

function KaiOSPage() {
  const [pattern, setPattern] = useState(initialPattern);
  const [cursor, setCursor] = useState({ x: 0, y: 0 });
  const [playhead, setPlayhead] = useState(-1);
  const [playing, setPlaying] = useState(false);
  const timer = useRef<number | null>(null);
  const audio = useRef<AudioContext | null>(null);
  const patternRef = useRef(pattern);
  patternRef.current = pattern;
  const cursorRef = useRef(cursor);
  cursorRef.current = cursor;

  const toggleStep = (x = cursorRef.current.x, y = cursorRef.current.y) => {
    setPattern((old) => old.map((row, rowIndex) => rowIndex === y ? row.map((on, stepIndex) => stepIndex === x ? !on : on) : row));
  };

  const togglePlayback = () => {
    if (playing) {
      if (timer.current !== null) window.clearInterval(timer.current);
      timer.current = null;
      setPlaying(false);
      setPlayhead(-1);
      return;
    }
    const AudioCtor = window.AudioContext;
    if (AudioCtor && !audio.current) audio.current = new AudioCtor();
    let position = 0;
    setPlaying(true);
    const context = audio.current;
    timer.current = window.setInterval(() => {
      const step = position;
      setPlayhead(step);
      if (context) patternRef.current.forEach((row, rowIndex) => { if (row[step]) playTone(context, rowIndex, step); });
      position = (position + 1) % 16;
    }, 145);
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.tagName === "INPUT" || target?.tagName === "SELECT") return;
      const key = event.key.toLowerCase();
      if (["arrowleft", "4"].includes(key)) { event.preventDefault(); setCursor((old) => ({ ...old, x: (old.x + 15) % 16 })); }
      else if (["arrowright", "6"].includes(key)) { event.preventDefault(); setCursor((old) => ({ ...old, x: (old.x + 1) % 16 })); }
      else if (["arrowup", "8"].includes(key)) { event.preventDefault(); setCursor((old) => ({ ...old, y: (old.y + 3) % 4 })); }
      else if (["arrowdown", "2"].includes(key)) { event.preventDefault(); setCursor((old) => ({ ...old, y: (old.y + 1) % 4 })); }
      else if (["enter", "5"].includes(key)) { event.preventDefault(); toggleStep(); }
      else if (key === " ") { event.preventDefault(); togglePlayback(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [playing]);

  useEffect(() => () => {
    if (timer.current !== null) window.clearInterval(timer.current);
    void audio.current?.close();
  }, []);

  return (
    <main className="grain min-h-[100dvh] bg-[#eee9dd]">
      <section className="mx-auto max-w-5xl px-4 pb-10 pt-8 sm:px-8 sm:pt-12">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div><BrandStamp label="LIGHTWEIGHT STUDIO EDITION" /><h1 className="mt-2 text-4xl font-bold tracking-[-.07em] text-[#222b3a] sm:text-5xl">Chiptune <span className="text-[#c7442c]">Pocket</span></h1></div>
          <Link href="/" className="mono rounded-md border border-[#c9beae] bg-[#fbf8f0] px-3 py-2 text-[10px] uppercase tracking-wider text-[#535861] hover:bg-[#e3dccf]" data-testid="link-pocket-home">Back to studio home</Link>
        </div>
        <p className="mt-4 max-w-xl text-sm leading-6 text-[#62656a]">A focused little 16-step sketchpad. Big targets, small footprint, familiar sounds. Built for keypad and D-pad navigation; it is not a KaiStore submission or certification claim.</p>

        <div className="mx-auto mt-8 max-w-[580px] overflow-hidden rounded-[28px] border-[8px] border-[#273141] bg-[#1c2530] shadow-[0_20px_50px_rgba(34,43,58,.2)]">
          <div className="flex items-center justify-between bg-[#161e28] px-5 py-2.5">
            <span className="mono text-[9px] tracking-[.18em] text-[#a8b8a2]">CT POCKET · 01</span>
            <span className="mono text-[9px] text-[#a8b8a2]">SPC700 <span className="ml-2 inline-block h-1.5 w-1.5 rounded-full bg-[#91bf7a]" /></span>
          </div>
          <div className="p-4 sm:p-6">
            <div className="flex items-center justify-between gap-3">
              <div><p className="mono text-[9px] uppercase tracking-[.17em] text-[#d9b856]">PATTERN 01 / 16 STEPS</p><h2 className="mt-1 text-xl font-bold tracking-tight text-[#f1efe6]">Small loop, big feeling.</h2></div>
              <button onClick={togglePlayback} className={`min-h-11 min-w-[86px] rounded-md px-4 text-xs font-bold ${playing ? "bg-[#d5684b] text-white" : "bg-[#d9b856] text-[#202b39]"}`} data-testid="button-pocket-play">{playing ? "STOP" : "PLAY"}</button>
            </div>
            <div className="mt-5 space-y-2">
              {tracks.map((name, rowIndex) => (
                <div key={name} className="grid grid-cols-[42px_repeat(8,minmax(0,1fr))] gap-1.5 sm:grid-cols-[54px_repeat(8,minmax(0,1fr))]">
                  <span className="mono flex items-center text-[8px] font-medium tracking-wide text-[#a9b0ae] sm:text-[9px]">{name}</span>
                  {Array.from({ length: 16 }, (_, visibleIndex) => {
                    const index = visibleIndex;
                    const active = pattern[rowIndex][index];
                    const selected = cursor.x === index && cursor.y === rowIndex;
                    const current = playhead === index;
                    return (
                      <button key={index} aria-label={`${name} step ${index + 1}${active ? " on" : " off"}`} aria-pressed={active} onClick={() => { setCursor({ x: index, y: rowIndex }); toggleStep(index, rowIndex); }} className={`aspect-square min-h-8 rounded-[3px] border transition-transform sm:min-h-10 ${active ? rowIndex === 0 ? "border-[#efd274] bg-[#dfb952]" : "border-[#dc765b] bg-[#d86548]" : "border-[#45515d] bg-[#303c48]"} ${selected ? "ring-2 ring-[#f6edcf] ring-offset-2 ring-offset-[#1c2530]" : ""} ${current ? "scale-110" : ""}`} data-testid={`button-pocket-step-${rowIndex}-${index}`} />
                    );
                  })}
                </div>
              ))}
            </div>
            <div className="mt-5 flex items-center justify-between border-t border-white/10 pt-4">
              <div className="mono text-[9px] text-[#a9b0ae]">STEP {String(cursor.x + 1).padStart(2, "0")} · {tracks[cursor.y]}</div>
              <button onClick={() => toggleStep()} className="inline-flex min-h-10 items-center gap-2 rounded-md border border-[#61707e] px-3 text-xs font-semibold text-[#f1efe6] hover:bg-[#35414c]" data-testid="button-pocket-toggle">Toggle step <Check size={14} /></button>
            </div>
          </div>
          <div className="flex justify-center bg-[#161e28] py-3">
            <div className="grid grid-cols-3 gap-1">
              <span />
              <button className="grid h-9 w-10 place-items-center rounded bg-[#33404b] text-[#e9e5d9]" aria-label="Move up" onClick={() => setCursor((old) => ({ ...old, y: (old.y + 3) % 4 }))} data-testid="button-dpad-up"><ArrowUp size={15} /></button><span />
              <button className="grid h-9 w-10 place-items-center rounded bg-[#33404b] text-[#e9e5d9]" aria-label="Move left" onClick={() => setCursor((old) => ({ ...old, x: (old.x + 15) % 16 }))} data-testid="button-dpad-left"><ArrowLeft size={15} /></button>
              <button className="grid h-9 w-10 place-items-center rounded bg-[#d9b856] text-[#202b39]" aria-label="Toggle selected step" onClick={() => toggleStep()} data-testid="button-dpad-ok"><Check size={15} /></button>
              <button className="grid h-9 w-10 place-items-center rounded bg-[#33404b] text-[#e9e5d9]" aria-label="Move right" onClick={() => setCursor((old) => ({ ...old, x: (old.x + 1) % 16 }))} data-testid="button-dpad-right"><ArrowRight size={15} /></button>
              <span />
              <button className="grid h-9 w-10 place-items-center rounded bg-[#33404b] text-[#e9e5d9]" aria-label="Move down" onClick={() => setCursor((old) => ({ ...old, y: (old.y + 1) % 4 }))} data-testid="button-dpad-down"><ArrowDown size={15} /></button><span />
            </div>
          </div>
        </div>

        <div className="mx-auto mt-8 max-w-[800px] rounded-xl border border-[#d7cec0] bg-[#fbf8f0] p-5">
          <div className="flex items-start justify-between gap-3"><div><p className="mono text-[9px] uppercase tracking-[.16em] text-[#a34632]">READY TO GO</p><h2 className="mt-1 text-lg font-bold text-[#222b3a]">Every sound, no account</h2></div><Headphones size={18} className="text-[#8c887e]" /></div>
          <p className="mt-2 max-w-2xl text-xs leading-5 text-[#6a6b68]">The pocket edition is a quick sketchpad. Open the full workstation for the sequencer, the sound library and every system module. Nothing is locked or tied to an account.</p>
          <a href="/studio/" className="mt-4 inline-flex min-h-10 items-center gap-2 rounded-md bg-[#222b3a] px-3 text-xs font-bold text-[#fff8e8]" data-testid="link-pocket-open-studio">Open the full workstation <ArrowRight size={14} /></a>
        </div>

        <div className="mx-auto mt-5 flex max-w-[800px] flex-wrap items-center justify-between gap-3 text-[10px] text-[#817c72]">
          <span className="inline-flex items-center gap-1.5"><Headphones size={13} /> Audio is generated on-device</span>
          <span className="inline-flex items-center gap-1.5"><Volume2 size={13} /> Browser audio starts after Play</span>
          <span className="inline-flex items-center gap-1.5"><Music2 size={13} /> No network needed to sketch a loop</span>
        </div>
      </section>
    </main>
  );
}
export default KaiOSPage;
