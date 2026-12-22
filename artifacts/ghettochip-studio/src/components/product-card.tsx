import { Check, Waves } from "lucide-react";
import type { RetroSystemProduct, SoundPackProduct } from "@workspace/api-client-react";

const palette = ["#e9b94c", "#d86a4f", "#638b70", "#607da1"];

export function SystemCard({ system, index = 0 }: { system: RetroSystemProduct; index?: number }) {
  return (
    <article className="group relative flex min-h-[270px] flex-col overflow-hidden rounded-xl border border-[#d7cec0] bg-[#fbf8f0] p-5 transition duration-200 hover:-translate-y-1 hover:border-[#b99a6d] hover:shadow-[0_16px_35px_rgba(50,43,31,.1)]" data-testid={`card-system-${system.id}`}>
      <div className="absolute -right-5 -top-6 h-28 w-28 rounded-full opacity-25 transition-transform duration-300 group-hover:scale-125" style={{ background: `radial-gradient(circle, ${palette[index % palette.length]}, transparent 69%)` }} />
      <div className="relative flex items-start justify-between gap-4">
        <div>
          <span className="mono text-[10px] uppercase tracking-[.17em] text-[#8b8072]">{system.manufacturer}</span>
          <h3 className="mt-2 text-2xl font-bold tracking-[-.05em] text-[#222b3a]">{system.name}</h3>
        </div>
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-[#e5efe4] text-[#426c57]">
          <Check size={18} />
        </span>
      </div>
      <p className="relative mt-3 text-sm leading-6 text-[#65676b]">{system.description}</p>
      <div className="mt-4 flex flex-wrap gap-1.5">
        {system.chipsets.map((chip) => <span className="mono rounded border border-[#e0d8ca] bg-[#f3eee3] px-2 py-1 text-[10px] text-[#66635d]" key={chip}>{chip}</span>)}
      </div>
      <div className="relative mt-auto flex items-end justify-between gap-3 pt-6">
        <div>
          <span className="mono block text-[10px] uppercase tracking-[.12em] text-[#8b8072]">Sound module</span>
          <strong className="mt-1 block text-xl tracking-tight text-[#222b3a]">Included</strong>
        </div>
        <a href={`/studio/?system=${encodeURIComponent(system.id)}`} className="inline-flex items-center gap-1.5 rounded-md border border-[#a9c0a9] px-3 py-2 text-xs font-semibold text-[#426c57] transition hover:bg-[#e5efe4]" data-testid={`link-open-system-${system.id}`}>
          <Check size={14} /> Use it
        </a>
      </div>
    </article>
  );
}

export function PackRow({ pack }: { pack: SoundPackProduct }) {
  return (
    <article className="grid gap-4 border-b border-[#ded7ca] py-5 last:border-b-0 sm:grid-cols-[1fr_auto] sm:items-center" data-testid={`row-pack-${pack.id}`}>
      <div className="flex gap-4">
        <div className="grid h-12 w-12 shrink-0 place-items-center rounded-lg bg-[#263345] text-[#e9b94c]"><Waves size={20} /></div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-bold text-[#222b3a]">{pack.name}</h3>
            <span className="rounded-full bg-[#e6efe3] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#45684c]">Included</span>
          </div>
          <p className="mt-1 text-sm leading-5 text-[#686b70]">{pack.description}</p>
          <p className="mono mt-2 text-[10px] uppercase tracking-[.12em] text-[#8b8072]">
            {pack.game}{pack.systemName ? ` · ${pack.systemName}` : pack.systemId ? ` · system ${pack.systemId}` : ""} · {pack.itemCount} sounds
          </p>
        </div>
      </div>
      <div className="flex items-center justify-between gap-4 pl-16 sm:justify-end sm:pl-0">
        <span className="mono whitespace-nowrap text-sm text-[#222b3a]" data-testid={`text-price-pack-${pack.id}`}>Free</span>
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#426c57]"><Check size={14} /> Ready</span>
      </div>
    </article>
  );
}
