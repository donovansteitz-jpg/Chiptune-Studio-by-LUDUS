import { ArrowDownRight, ArrowRight, AudioLines, ChevronRight, CircleCheck, CircleHelp, Disc3, Gamepad2, Layers3, Radio } from "lucide-react";
import { Link } from "wouter";
import { BrandStamp, } from "@/components/site-shell";
import { useDlcCatalog } from "@/hooks/use-dlc-catalog";
import { SystemCard } from "@/components/product-card";

function HomePage() {
  const { catalog, health } = useDlcCatalog();
  const systems = catalog.data?.systems ?? [];
  const status = health.data?.status;
  return (
    <main className="grain min-h-[100dvh] overflow-hidden">
      <section className="page-grid relative border-b border-[#d7cec0]">
        <div className="mx-auto grid max-w-7xl items-center gap-10 px-5 pb-16 pt-14 sm:px-8 sm:pb-24 sm:pt-20 lg:grid-cols-[1.04fr_.96fr] lg:gap-14">
          <div className="relative z-10 reveal">
            <BrandStamp label="BROWSER-BASED RETRO WORKSTATION" />
            <h1 className="mt-6 max-w-3xl text-[clamp(3.7rem,9vw,7.5rem)] font-bold leading-[.83] tracking-[-.085em] text-[#222b3a]">
              Make it<br /><span className="text-[#c7442c]">sound old.</span>
            </h1>
            <p className="mt-7 max-w-lg text-base leading-7 text-[#5f6268] sm:text-lg">A hands-on music workstation for loops with a little 8-bit dust in the speakers. Start with the SNES, or open any other system whenever you like.</p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <a href="/studio/" className="group inline-flex min-h-12 items-center justify-center gap-3 rounded-md bg-[#c7442c] px-5 font-bold text-[#fff9e9] shadow-[4px_4px_0_#9d3524] transition hover:translate-x-0.5 hover:translate-y-0.5 hover:shadow-[2px_2px_0_#9d3524]" data-testid="link-open-workstation">
                <AudioLines size={18} /> Open the workstation <ArrowRight size={16} className="transition-transform group-hover:translate-x-1" />
              </a>
              <Link href="/store" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-md border border-[#c9beae] bg-[#fbf8f0]/80 px-5 font-semibold text-[#343b49] transition hover:bg-[#ece5d9]" data-testid="link-browse-store">
                Browse systems & packs <ArrowDownRight size={16} />
              </Link>
            </div>
            <div className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-2">
              <span className="inline-flex items-center gap-2 text-xs font-medium text-[#62666a]"><CircleCheck size={15} className="text-[#4b795d]" /> 10 chip systems included, from S-DSP to SID</span>
              <span className="inline-flex items-center gap-2 text-xs font-medium text-[#62666a]"><CircleCheck size={15} className="text-[#4b795d]" /> Save locally in your browser</span>
            </div>
          </div>
          <div className="relative mx-auto w-full max-w-[620px] reveal-delay">
            <div className="absolute -inset-6 rounded-full bg-[#e6b84b]/15 blur-2xl" />
            <div className="relative rotate-[1.2deg] rounded-2xl border-[5px] border-[#222b3a] bg-[#263345] p-3 shadow-[12px_18px_0_rgba(34,43,58,.14)] sm:p-5">
              <div className="mb-4 flex items-center justify-between border-b border-white/15 pb-3">
                <div><span className="mono text-[10px] tracking-[.18em] text-[#e9b94c]">CT / 01</span><h2 className="mt-1 text-sm font-bold tracking-wide text-[#f8f2e7]">PATTERN LAB</h2></div>
                <div className="flex gap-1.5"><span className="h-2 w-2 rounded-full bg-[#d95e42]" /><span className="h-2 w-2 rounded-full bg-[#e4b84d]" /><span className="h-2 w-2 rounded-full bg-[#6b9a76]" /></div>
              </div>
              <div className="grid grid-cols-[48px_repeat(8,1fr)] gap-1.5 sm:grid-cols-[64px_repeat(8,1fr)]">
                {["KICK", "SNARE", "BASS", "LEAD"].map((name, row) => (
                  <div className="contents" key={name}>
                    <span className="mono flex items-center text-[8px] font-medium tracking-wider text-[#c6c4bc] sm:text-[10px]">{name}</span>
                    {Array.from({ length: 8 }, (_, i) => {
                      const active = [0, 4].includes(i) && row < 2 || (i + row * 3) % 7 === 1;
                      return <span key={i} className={`aspect-square rounded-[3px] border ${active ? (row === 0 ? "border-[#f0c758] bg-[#e9b94c] shadow-[inset_0_-3px_0_rgba(0,0,0,.16)]" : "border-[#db7154] bg-[#d96347]") : "border-white/10 bg-[#354354]"}`} />;
                    })}
                  </div>
                ))}
              </div>
              <div className="mt-4 flex items-center justify-between rounded-lg border border-white/10 bg-[#1e2a39] px-3 py-2.5">
                <div className="flex items-center gap-2"><span className="h-2 w-2 animate-pulse rounded-full bg-[#80b387]" /><span className="mono text-[10px] text-[#c6c4bc]">SPC700 · 16-STEP LOOP</span></div>
                <div className="flex gap-1"><span className="h-5 w-5 rounded-full border border-white/25" /><span className="h-5 w-5 rounded-full border border-white/25" /><span className="h-5 w-5 rounded-full border border-[#e9b94c] bg-[#e9b94c]" /></div>
              </div>
              <div className="absolute -bottom-7 -left-5 rounded-lg border border-[#d6c5a3] bg-[#f6e7bf] px-3 py-2 shadow-lg sm:-left-8">
                <span className="mono block text-[9px] uppercase tracking-widest text-[#8a6b2f]">Current voice</span><strong className="text-xs text-[#343b49]">Glass arcade lead</strong>
              </div>
              <div className="absolute -right-3 -top-4 grid h-12 w-12 place-items-center rounded-full border-[3px] border-[#263345] bg-[#c7442c] text-[#fff8e8] shadow-md sm:-right-5 sm:h-14 sm:w-14"><Disc3 size={25} /></div>
            </div>
            <div className="mono mt-9 text-center text-[9px] uppercase tracking-[.2em] text-[#8a857b]">A sequencer with a past and a future</div>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-5 py-14 sm:px-8 sm:py-20">
        <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
          <div><BrandStamp label="YOUR FIRST SOUND" /><h2 className="mt-3 text-3xl font-bold tracking-[-.06em] text-[#222b3a] sm:text-4xl">The studio starts with a classic.</h2></div>
          <a href="/studio/" className="inline-flex w-fit items-center gap-2 text-sm font-bold text-[#bf452e] hover:underline" data-testid="link-open-snes-studio">Browse every system <ArrowRight size={15} /></a>
        </div>
        <div className="mt-8 grid gap-4 md:grid-cols-[1.15fr_.85fr]">
          <div className="relative overflow-hidden rounded-xl bg-[#263345] p-6 text-[#f8f2e7] sm:p-8">
            <div className="absolute -right-9 -top-10 h-52 w-52 rounded-full border-[24px] border-[#d5aa4c]/15" />
            <span className="mono text-[10px] uppercase tracking-[.2em] text-[#e9b94c]">SOUND ENGINE / BASE 01</span>
            <h3 className="mt-4 max-w-md text-3xl font-bold leading-[1] tracking-[-.06em] sm:text-4xl">SPC700 warmth.<br />S-DSP snap.</h3>
            <p className="mt-4 max-w-md text-sm leading-6 text-[#d4d1c8]">The sample-based sound of the 16-bit era is already in the room. No checkout, no gatekeeping.</p>
            <a href="/studio/" className="mt-6 inline-flex items-center gap-2 rounded-md bg-[#e9b94c] px-4 py-2.5 text-sm font-bold text-[#263345] hover:bg-[#f1cb72]" data-testid="link-start-making-music">Start making music <ArrowRight size={15} /></a>
          </div>
          <div className="grid grid-cols-2 gap-3">
            {[
              { icon: Gamepad2, title: "Chip modules", text: "Switch the character of your sound." },
              { icon: Layers3, title: "Sound packs", text: "Drop-in kits, instruments and textures." },
              { icon: Radio, title: "Browser studio", text: "No install. Your workstation stays local." },
              { icon: CircleHelp, title: "Keypad edition", text: "A lighter way in on feature phones." },
            ].map(({ icon: Icon, title, text }) => <div key={title} className="rounded-xl border border-[#d7cec0] bg-[#fbf8f0] p-4 sm:p-5"><Icon size={19} className="text-[#c7442c]" /><h3 className="mt-4 text-sm font-bold text-[#222b3a]">{title}</h3><p className="mt-1 text-xs leading-5 text-[#6d6d6b]">{text}</p></div>)}
          </div>
        </div>
      </section>

      <section className="border-y border-[#d7cec0] bg-[#eee9dd]">
        <div className="mx-auto max-w-7xl px-5 py-14 sm:px-8 sm:py-20">
          <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
            <div><BrandStamp label="EXPAND THE RACK" /><h2 className="mt-3 text-3xl font-bold tracking-[-.06em] text-[#222b3a] sm:text-4xl">More chips. More corners.</h2><p className="mt-2 max-w-xl text-sm leading-6 text-[#676a6c]">Every system module and every sound pack is included. No account, no checkout, no locks.</p></div>
            <Link href="/store" className="inline-flex w-fit items-center gap-2 rounded-md bg-[#222b3a] px-4 py-3 text-sm font-semibold text-[#fff8e8] transition hover:bg-[#354354]" data-testid="link-view-all-systems">View the full catalog <ChevronRight size={16} /></Link>
          </div>
          {catalog.isLoading ? <div className="mt-8 grid gap-4 md:grid-cols-2"><div className="h-64 animate-pulse rounded-xl bg-[#ded7ca]" /><div className="h-64 animate-pulse rounded-xl bg-[#ded7ca]" /></div> :
            catalog.isError ? <div className="mt-8 rounded-xl border border-[#e3b2a7] bg-[#f9e8e2] p-6 text-sm text-[#8b3226]" role="alert" data-testid="error-home-catalog">The sound catalog could not load. <button className="ml-2 font-bold underline" onClick={() => void catalog.refetch()}>Try again</button></div> :
              systems.length ? <div className="mt-8 grid gap-4 md:grid-cols-2">{systems.filter((system) => system.id !== "snes_sdsp").slice(0, 2).map((system, i) => <SystemCard key={system.id} system={system} index={i} />)}</div> :
                <div className="mt-8 rounded-xl border border-dashed border-[#c8bead] p-7 text-center text-sm text-[#686b70]" data-testid="empty-home-catalog">The catalog is being tuned. Come back shortly.</div>}
          <div className="mono mt-5 flex items-center gap-2 text-[10px] uppercase tracking-[.14em] text-[#7f7a70]" data-testid="status-service"><span className={`h-2 w-2 rounded-full ${status === "ok" ? "bg-[#4b795d]" : health.isError ? "bg-[#c7442c]" : "bg-[#d5aa4c]"}`} />{health.isLoading ? "Checking service" : status ? `Service ${status}` : "Service status unavailable"}</div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-5 py-14 sm:px-8 sm:py-20">
        <div className="grid gap-8 md:grid-cols-[.8fr_1.2fr] md:items-center">
          <div><BrandStamp label="SMALL SCREEN, BIG LOOP" /><h2 className="mt-3 text-3xl font-bold leading-tight tracking-[-.06em] text-[#222b3a] sm:text-4xl">Pocket-sized<br />pattern maker.</h2></div>
          <div className="flex flex-col justify-between gap-6 rounded-xl border border-[#d7cec0] bg-[#fbf8f0] p-6 sm:flex-row sm:items-center sm:p-8">
            <div><p className="max-w-md text-sm leading-6 text-[#65676b]">KaiOS gets a trimmed-down studio with big keypad targets, a focused step pattern and the same sound library.</p><span className="mono mt-4 inline-flex rounded bg-[#ece5d9] px-2 py-1 text-[10px] text-[#69655f]">LIGHTWEIGHT BY DESIGN · NO STORE SUBMISSION CLAIM</span></div>
            <Link href="/kaios" className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-md border border-[#222b3a] px-4 text-sm font-bold text-[#222b3a] transition hover:bg-[#222b3a] hover:text-[#fff8e8]" data-testid="link-explore-kaios">Try the edition <ArrowRight size={15} /></Link>
          </div>
        </div>
      </section>
      <footer className="border-t border-[#d7cec0] bg-[#222b3a] px-5 py-6 text-[#d0cfc7]">
        <div className="mx-auto flex max-w-7xl flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <span className="mono text-[10px] uppercase tracking-[.16em]">CHIPTUNE STUDIO / MAKE IT YOURS</span>
          <div className="flex flex-wrap items-center gap-4">
            <Link href="/chip-tuning" className="text-xs text-[#d0cfc7] underline underline-offset-4 hover:text-[#fff8e8]" data-testid="link-chip-tuning">Chip tuning</Link>
            <span className="text-xs text-[#a9a9a3]">A browser workstation for sounds with history.</span>
          </div>
        </div>
      </footer>
    </main>
  );
}
export default HomePage;
