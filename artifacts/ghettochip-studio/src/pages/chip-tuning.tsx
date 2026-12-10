import { ArrowRight, AudioLines, Cpu, Radio, Sliders, Sparkles } from "lucide-react";
import { Link } from "wouter";
import { BrandStamp } from "@/components/site-shell";

function ChipTuningPage() {
  return (
    <main className="grain min-h-[100dvh] overflow-hidden">
      <section className="page-grid relative border-b border-[#d7cec0]">
        <div className="mx-auto max-w-7xl px-5 pb-16 pt-14 sm:px-8 sm:pb-24 sm:pt-20">
          <div className="max-w-3xl reveal">
            <BrandStamp label="BRAND DEFINITION · CHIP + TUNE" />
            <h1 className="mt-6 text-[clamp(3.2rem,8vw,6.4rem)] font-bold leading-[.88] tracking-[-.075em] text-[#222b3a]">
              Chip Tuning.<br />
              <span className="text-[#c7442c]">Compound chiptune.</span>
            </h1>
            <p className="mt-7 max-w-2xl text-base leading-7 text-[#5f6268] sm:text-lg">
              <strong>Chiptune</strong> is more than a genre—it is a compound word built from <strong>chip</strong> and <strong>tune</strong>, and a brand name in its own right. Here, <strong>chip tuning</strong> means dialing raw programmable sound hardware directly to your ear: you will be able to <strong>chip tune with Ghettochip</strong> across classic console architectures right in your browser.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <a
                href="/studio/"
                className="group inline-flex min-h-12 items-center justify-center gap-3 rounded-md bg-[#c7442c] px-5 font-bold text-[#fff9e9] shadow-[4px_4px_0_#9d3524] transition hover:translate-x-0.5 hover:translate-y-0.5 hover:shadow-[2px_2px_0_#9d3524]"
                data-testid="link-chip-tuning-studio"
              >
                <AudioLines size={18} /> Chip tune with Ghettochip{" "}
                <ArrowRight size={16} className="transition-transform group-hover:translate-x-1" />
              </a>
              <Link
                href="/"
                className="inline-flex min-h-12 items-center justify-center gap-2 rounded-md border border-[#c9beae] bg-[#fbf8f0]/80 px-5 font-semibold text-[#343b49] transition hover:bg-[#ece5d9]"
              >
                Back to introduction
              </Link>
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-5 py-14 sm:px-8 sm:py-20">
        <div className="grid gap-6 md:grid-cols-3">
          <div className="rounded-xl border border-[#d7cec0] bg-[#fbf8f0] p-6">
            <Cpu size={20} className="text-[#c7442c]" />
            <span className="mono mt-4 block text-[10px] uppercase tracking-[.16em] text-[#77766f]">PART 01 · CHIP</span>
            <h2 className="mt-2 text-xl font-bold tracking-tight text-[#222b3a]">The Silicon Circuit</h2>
            <p className="mt-2 text-sm leading-6 text-[#62666a]">
              Every synthesizer voice starts at the register level—pulse widths, wavetables, FM operators, and SPC700 sample blocks modeled after real hardware.
            </p>
          </div>

          <div className="rounded-xl border border-[#d7cec0] bg-[#fbf8f0] p-6">
            <Sliders size={20} className="text-[#c7442c]" />
            <span className="mono mt-4 block text-[10px] uppercase tracking-[.16em] text-[#77766f]">PART 02 · TUNE</span>
            <h2 className="mt-2 text-xl font-bold tracking-tight text-[#222b3a]">The Hands-On Craft</h2>
            <p className="mt-2 text-sm leading-6 text-[#62666a]">
              Tuning a chip means sculpting pitch envelopes, arpeggio tables, and step-sequenced grooves until the hardware sings with unmistakable grit.
            </p>
          </div>

          <div className="rounded-xl border border-[#222b3a] bg-[#263345] p-6 text-[#f8f2e7]">
            <Sparkles size={20} className="text-[#e9b94c]" />
            <span className="mono mt-4 block text-[10px] uppercase tracking-[.16em] text-[#e9b94c]">COMPOUND · CHIPTUNE</span>
            <h2 className="mt-2 text-xl font-bold tracking-tight">Chip Tune with Ghettochip</h2>
            <p className="mt-2 text-sm leading-6 text-[#d4d1c8]">
              Brought together as one compound word—<strong>chiptune</strong>—Ghettochip turns vintage silicon into an instrument you can tune, sequence, and make your own.
            </p>
          </div>
        </div>

        <div className="mt-10 flex flex-col justify-between gap-6 rounded-xl border border-[#d7cec0] bg-[#eee9dd] p-6 sm:flex-row sm:items-center sm:p-8">
          <div>
            <span className="mono inline-flex items-center gap-2 text-[10px] uppercase tracking-[.16em] text-[#a34632]">
              <Radio size={13} /> READY TO DIAL IT IN
            </span>
            <h3 className="mt-2 text-2xl font-bold tracking-[-.04em] text-[#222b3a]">
              You will be able to chip tune with Ghettochip.
            </h3>
            <p className="mt-1 max-w-xl text-sm leading-6 text-[#62666a]">
              Jump straight into the browser workstation with the SNES SPC700 / S-DSP module unlocked, or explore additional chip modules in the catalog.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-3">
            <a
              href="/studio/"
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-[#222b3a] px-4 text-sm font-bold text-[#fff8e8] transition hover:bg-[#354354]"
            >
              Launch Studio <ArrowRight size={15} />
            </a>
            <Link
              href="/store"
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-[#222b3a] px-4 text-sm font-bold text-[#222b3a] transition hover:bg-[#222b3a] hover:text-[#fff8e8]"
            >
              Explore Chips
            </Link>
          </div>
        </div>
      </section>

      <footer className="border-t border-[#d7cec0] bg-[#222b3a] px-5 py-6 text-[#d0cfc7]">
        <div className="mx-auto flex max-w-7xl flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <span className="mono text-[10px] uppercase tracking-[.16em]">GHETTOCHIP STUDIO / CHIP TUNING</span>
          <span className="text-xs text-[#a9a9a3]">Compound chiptune—chip tune with Ghettochip.</span>
        </div>
      </footer>
    </main>
  );
}

export default ChipTuningPage;
