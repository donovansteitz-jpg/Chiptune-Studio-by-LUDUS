import { ArrowLeft, AudioLines, Radio } from "lucide-react";

export default function NotFound() {
  return (
    <main className="page-grid grain grid min-h-[100dvh] place-items-center bg-[#f1eee5] px-4 py-16">
      <div className="w-full max-w-xl rounded-2xl border border-[#d7cec0] bg-[#fbf8f0] p-8 text-center shadow-[0_18px_55px_rgba(42,38,31,.08)] sm:p-10">
        <span className="mono inline-flex items-center gap-2 rounded-full border border-[#e3cdbe] bg-[#f6e7bf] px-3 py-1 text-[10px] uppercase tracking-[.16em] text-[#8a6b2f]">
          <Radio size={12} /> Error 404
        </span>
        <h1 className="mt-5 text-4xl font-bold leading-[.95] tracking-[-.06em] text-[#222b3a] sm:text-5xl">
          This track is
          <br />
          <span className="text-[#c7442c]">not on the tape.</span>
        </h1>
        <p className="mt-4 text-sm leading-6 text-[#62666a]">
          The page you asked for does not exist. The workstation and the sound catalog are still here.
        </p>
        <div className="mt-7 flex flex-col justify-center gap-3 sm:flex-row">
          <a
            href="/studio/"
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-[#c7442c] px-4 text-sm font-bold text-[#fff9e9] transition hover:bg-[#a93623]"
          >
            <AudioLines size={16} /> Open the workstation
          </a>
          <a
            href="/"
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-[#222b3a] px-4 text-sm font-semibold text-[#222b3a] transition hover:bg-[#222b3a] hover:text-[#fff8e8]"
          >
            <ArrowLeft size={16} /> Back to the storefront
          </a>
        </div>
      </div>
    </main>
  );
}
