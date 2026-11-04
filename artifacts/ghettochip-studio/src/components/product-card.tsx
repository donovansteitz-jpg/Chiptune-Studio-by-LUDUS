import { useState } from "react";
import { ArrowUpRight, Check, LockKeyhole, ShoppingCart, Waves } from "lucide-react";
import type { RetroSystemProduct, SoundPackProduct } from "@workspace/api-client-react";
import { useDlcCommerce } from "@/hooks/use-dlc-commerce";

type Commerce = ReturnType<typeof useDlcCommerce>;
const money = (cents: number) => new Intl.NumberFormat(undefined, { style: "currency", currency: "USD" }).format(cents / 100);

export function SystemCard({ system, commerce, index = 0 }: { system: RetroSystemProduct; commerce: Commerce; index?: number }) {
  const owned = system.baseIncluded || Boolean(commerce.entitlements.data?.systemIds.includes(system.id));
  const [message, setMessage] = useState("");
  const palette = ["#e9b94c", "#d86a4f", "#638b70", "#607da1"];
  return (
    <article className="group relative flex min-h-[270px] flex-col overflow-hidden rounded-xl border border-[#d7cec0] bg-[#fbf8f0] p-5 transition duration-200 hover:-translate-y-1 hover:border-[#b99a6d] hover:shadow-[0_16px_35px_rgba(50,43,31,.1)]" data-testid={`card-system-${system.id}`}>
      <div className="absolute -right-5 -top-6 h-28 w-28 rounded-full opacity-25 transition-transform duration-300 group-hover:scale-125" style={{ background: `radial-gradient(circle, ${palette[index % palette.length]}, transparent 69%)` }} />
      <div className="relative flex items-start justify-between gap-4">
        <div>
          <span className="mono text-[10px] uppercase tracking-[.17em] text-[#8b8072]">{system.manufacturer}</span>
          <h3 className="mt-2 text-2xl font-bold tracking-[-.05em] text-[#222b3a]">{system.name}</h3>
        </div>
        <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-lg ${owned ? "bg-[#e5efe4] text-[#426c57]" : "bg-[#f1e8d6] text-[#ab5b38]"}`}>
          {owned ? <Check size={18} /> : <Waves size={18} />}
        </span>
      </div>
      <p className="relative mt-3 text-sm leading-6 text-[#65676b]">{system.description}</p>
      <div className="mt-4 flex flex-wrap gap-1.5">
        {system.chipsets.map((chip) => <span className="mono rounded border border-[#e0d8ca] bg-[#f3eee3] px-2 py-1 text-[10px] text-[#66635d]" key={chip}>{chip}</span>)}
      </div>
      <div className="relative mt-auto flex items-end justify-between gap-3 pt-6">
        <div>
          <span className="mono block text-[10px] uppercase tracking-[.12em] text-[#8b8072]">{owned ? (system.baseIncluded ? "Base instrument" : "In your library") : "One-time module"}</span>
          <strong className="mt-1 block text-xl tracking-tight text-[#222b3a]">{owned ? (system.baseIncluded ? "Included" : "Owned") : money(system.priceCents)}</strong>
        </div>
        {owned ? <span className="inline-flex items-center gap-1.5 rounded-md border border-[#a9c0a9] px-3 py-2 text-xs font-semibold text-[#426c57]"><Check size={14} /> Ready</span> :
          <button onClick={() => { setMessage(""); commerce.startCheckout("system", system.id); }} disabled={commerce.checkout.isPending} className="inline-flex items-center gap-2 rounded-md bg-[#c7442c] px-3 py-2.5 text-xs font-bold text-white transition hover:bg-[#a93623] disabled:opacity-50" data-testid={`button-buy-system-${system.id}`}>
            <ShoppingCart size={14} /> {commerce.checkout.isPending ? "Opening…" : commerce.isSignedIn ? "Get module" : "Sign in to buy"}
          </button>}
      </div>
      {commerce.checkout.isError && <p className="mt-3 text-xs text-[#a3382d]" role="alert" data-testid={`error-checkout-system-${system.id}`}>Checkout could not start. Please try again.</p>}
      {message && <p className="mt-2 text-xs text-[#a3382d]">{message}</p>}
    </article>
  );
}

export function PackRow({ pack, commerce }: { pack: SoundPackProduct; commerce: Commerce }) {
  const owned = Boolean(commerce.entitlements.data?.packIds.includes(pack.id));
  const complimentary = pack.freeForNewUsers || pack.priceCents === null || pack.priceCents === 0;
  const price = pack.priceCents === null || pack.priceCents === 0 ? "Complimentary" : money(pack.priceCents);
  return (
    <article className="grid gap-4 border-b border-[#ded7ca] py-5 last:border-b-0 sm:grid-cols-[1fr_auto] sm:items-center" data-testid={`row-pack-${pack.id}`}>
      <div className="flex gap-4">
        <div className="grid h-12 w-12 shrink-0 place-items-center rounded-lg bg-[#263345] text-[#e9b94c]"><Waves size={20} /></div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-bold text-[#222b3a]">{pack.name}</h3>
            {pack.freeForNewUsers && <span className="rounded-full bg-[#e6efe3] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#45684c]">New accounts</span>}
            {owned && <span className="rounded-full bg-[#e6efe3] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#45684c]">In library</span>}
          </div>
          <p className="mt-1 text-sm leading-5 text-[#686b70]">{pack.description}</p>
          <p className="mono mt-2 text-[10px] uppercase tracking-[.12em] text-[#8b8072]">
            {pack.game}{pack.systemName ? ` · ${pack.systemName}` : pack.systemId ? ` · system ${pack.systemId}` : ""} · {pack.itemCount} sounds
          </p>
        </div>
      </div>
      <div className="flex items-center justify-between gap-4 pl-16 sm:justify-end sm:pl-0">
        <strong className="mono whitespace-nowrap text-sm text-[#222b3a]" data-testid={`text-price-pack-${pack.id}`}>{price}</strong>
        {owned ? <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#426c57]"><Check size={14} /> Ready</span> :
          complimentary ? <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#66635d]"><LockKeyhole size={13} /> Complimentary</span> :
            <button onClick={() => commerce.startCheckout("sound_pack", pack.id)} disabled={commerce.checkout.isPending} className="inline-flex min-h-10 items-center gap-2 rounded-md border border-[#c7442c] px-3 py-2 text-xs font-bold text-[#ae3f29] transition hover:bg-[#c7442c] hover:text-white disabled:opacity-50" data-testid={`button-buy-pack-${pack.id}`}>
              <ArrowUpRight size={14} /> {commerce.isSignedIn ? "Get pack" : "Sign in to buy"}
            </button>}
      </div>
      {commerce.checkout.isError && <p className="col-span-full ml-16 text-xs text-[#a3382d]" role="alert" data-testid={`error-checkout-pack-${pack.id}`}>Checkout could not start. Please try again.</p>}
    </article>
  );
}

