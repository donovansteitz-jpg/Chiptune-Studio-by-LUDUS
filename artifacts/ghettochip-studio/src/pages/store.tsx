import { useMemo, useState } from "react";
import { ArrowRight, Check, Filter, RefreshCw, Search, ShoppingBag, SlidersHorizontal, UserRound } from "lucide-react";
import { Link } from "wouter";
import { PackRow, SystemCard } from "@/components/product-card";
import { BrandStamp } from "@/components/site-shell";
import { useDlcCommerce } from "@/hooks/use-dlc-commerce";

type PackFilter = "all" | "paid" | "complimentary";

function StorePage() {
  const commerce = useDlcCommerce();
  const [query, setQuery] = useState("");
  const [packFilter, setPackFilter] = useState<PackFilter>("all");
  const [tab, setTab] = useState<"systems" | "packs">("systems");
  const systems = commerce.catalog.data?.systems ?? [];
  const packs = commerce.catalog.data?.packs ?? [];
  const search = query.trim().toLowerCase();
  const filteredSystems = useMemo(() => systems.filter((item) =>
    `${item.name} ${item.manufacturer} ${item.chipsets.join(" ")}`.toLowerCase().includes(search),
  ), [systems, search]);
  const filteredPacks = useMemo(() => packs.filter((item) => {
    const matches = `${item.name} ${item.description} ${item.game} ${item.systemName ?? ""}`.toLowerCase().includes(search);
    const isComplimentary = item.freeForNewUsers || item.priceCents === null || item.priceCents === 0;
    return matches && (packFilter === "all" || (packFilter === "complimentary" ? isComplimentary : !isComplimentary));
  }), [packs, search, packFilter]);
  const overview = commerce.overview.data;
  const systemCount = systems.length;
  const packCount = packs.length;
  const paidSystems = systems.filter((system) => !system.baseIncluded);
  const ownedSystems = commerce.entitlements.data?.systemIds.length ?? 0;
  const ownedPacks = commerce.entitlements.data?.packIds.length ?? 0;

  return (
    <main className="grain min-h-[100dvh]">
      <section className="border-b border-[#d7cec0] bg-[#eee9dd]">
        <div className="mx-auto max-w-7xl px-5 pb-9 pt-10 sm:px-8 sm:pb-12 sm:pt-14">
          <div className="flex flex-col justify-between gap-7 lg:flex-row lg:items-end">
            <div className="max-w-2xl">
              <BrandStamp label="GHETTOCHIP SOUND DEPARTMENT" />
              <h1 className="mt-4 text-5xl font-bold leading-[.9] tracking-[-.075em] text-[#222b3a] sm:text-7xl">The parts<br />that make it <span className="text-[#c7442c]">yours.</span></h1>
              <p className="mt-5 max-w-xl text-sm leading-6 text-[#65676b] sm:text-base">Bring another console's character into the room, or pick a sound pack for the next loop. Browse freely; payment and access are always checked server-side.</p>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:min-w-[350px]">
              <div className="rounded-lg border border-[#d7cec0] bg-[#fbf8f0] p-4"><span className="mono text-[9px] uppercase tracking-[.15em] text-[#8b8072]">Systems in catalog</span><strong className="mt-1 block text-2xl text-[#222b3a]" data-testid="text-system-count">{overview?.systemCount ?? systemCount}</strong></div>
              <div className="rounded-lg border border-[#d7cec0] bg-[#fbf8f0] p-4"><span className="mono text-[9px] uppercase tracking-[.15em] text-[#8b8072]">Sound packs</span><strong className="mt-1 block text-2xl text-[#222b3a]" data-testid="text-pack-count">{overview?.packCount ?? packCount}</strong></div>
              <div className="rounded-lg border border-[#d7cec0] bg-[#fbf8f0] p-4"><span className="mono text-[9px] uppercase tracking-[.15em] text-[#8b8072]">Systems owned</span><strong className="mt-1 block text-2xl text-[#426c57]" data-testid="text-owned-system-count">{commerce.isSignedIn ? overview?.ownedSystemCount ?? ownedSystems : "—"}</strong></div>
              <div className="rounded-lg border border-[#d7cec0] bg-[#fbf8f0] p-4"><span className="mono text-[9px] uppercase tracking-[.15em] text-[#8b8072]">Packs owned</span><strong className="mt-1 block text-2xl text-[#426c57]" data-testid="text-owned-pack-count">{commerce.isSignedIn ? overview?.ownedPackCount ?? ownedPacks : "—"}</strong></div>
            </div>
          </div>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <label className="flex min-h-11 flex-1 items-center gap-3 rounded-md border border-[#cfc5b7] bg-[#fbf8f0] px-3 text-[#74716a]">
              <Search size={17} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Find a chip, game, or sound..." className="w-full bg-transparent text-sm text-[#222b3a] outline-none placeholder:text-[#999289]" data-testid="input-search-catalog" />
            </label>
            {commerce.isSignedIn ? (
              <button onClick={() => void commerce.restore()} disabled={commerce.entitlements.isFetching || commerce.overview.isFetching} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-[#222b3a] px-4 text-sm font-semibold text-[#222b3a] transition hover:bg-[#222b3a] hover:text-white disabled:opacity-50" data-testid="button-restore-purchases">
                <RefreshCw size={15} className={commerce.entitlements.isFetching ? "animate-spin" : ""} /> Restore purchases
              </button>
            ) : (
              <Link href="/sign-in" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-[#222b3a] px-4 text-sm font-semibold text-[#222b3a] transition hover:bg-[#222b3a] hover:text-white" data-testid="link-sign-in-restore"><UserRound size={15} /> Sign in to restore</Link>
            )}
          </div>
          {!commerce.isSignedIn && <p className="mt-3 flex items-center gap-2 text-xs text-[#72716b]" data-testid="status-signed-out"><UserRound size={14} /> Public catalog. Sign in only when you’re ready to purchase or restore.</p>}
          {commerce.entitlements.isError && commerce.isSignedIn && <p className="mt-3 rounded-md border border-[#e3b2a7] bg-[#f9e8e2] px-3 py-2 text-xs text-[#8b3226]" role="alert" data-testid="error-entitlements">We couldn't restore your collection right now. Please try again.</p>}
        </div>
      </section>

      <div className="mx-auto max-w-7xl px-5 py-8 sm:px-8 sm:py-12">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#d7cec0] pb-4">
          <div className="flex gap-1 rounded-lg bg-[#e9e3d7] p-1">
            <button onClick={() => setTab("systems")} className={`rounded-md px-4 py-2 text-sm font-bold transition ${tab === "systems" ? "bg-[#fbf8f0] text-[#222b3a] shadow-sm" : "text-[#77736d]"}`} data-testid="tab-systems"><SlidersHorizontal size={14} className="mr-2 inline" />Systems <span className="mono ml-1 text-[10px]">{systemCount}</span></button>
            <button onClick={() => setTab("packs")} className={`rounded-md px-4 py-2 text-sm font-bold transition ${tab === "packs" ? "bg-[#fbf8f0] text-[#222b3a] shadow-sm" : "text-[#77736d]"}`} data-testid="tab-packs"><ShoppingBag size={14} className="mr-2 inline" />Packs <span className="mono ml-1 text-[10px]">{packCount}</span></button>
          </div>
          {tab === "packs" && <div className="flex items-center gap-1 text-xs text-[#77736d]"><Filter size={14} />{(["all", "paid", "complimentary"] as const).map((filter) => <button key={filter} onClick={() => setPackFilter(filter)} className={`rounded px-2.5 py-1.5 capitalize ${packFilter === filter ? "bg-[#222b3a] text-[#fff8e8]" : "hover:bg-[#e9e3d7]"}`} data-testid={`filter-packs-${filter}`}>{filter}</button>)}</div>}
        </div>
        {commerce.checkout.isError && <div className="mt-5 flex items-center justify-between gap-3 rounded-md border border-[#e3b2a7] bg-[#f9e8e2] px-4 py-3 text-sm text-[#8b3226]" role="alert" data-testid="error-checkout">The checkout session could not be created. Your access has not changed. Try again in a moment.</div>}
        {commerce.catalog.isLoading ? <div className="grid gap-4 py-7 md:grid-cols-2 xl:grid-cols-3">{[0, 1, 2].map((i) => <div key={i} className="h-64 animate-pulse rounded-xl bg-[#e6e0d4]" />)}</div> :
          commerce.catalog.isError ? <div className="my-8 rounded-xl border border-[#e3b2a7] bg-[#f9e8e2] p-7 text-[#8b3226]" role="alert" data-testid="error-catalog"><h2 className="font-bold">Catalog unavailable</h2><p className="mt-2 text-sm">We couldn't load systems and packs. Your existing studio remains available.</p><button onClick={() => void commerce.catalog.refetch()} className="mt-4 inline-flex items-center gap-2 rounded-md border border-[#b9503c] px-3 py-2 text-sm font-semibold" data-testid="button-retry-catalog">Try again <RefreshCw size={14} /></button></div> :
            tab === "systems" ? (
              <section className="py-7" aria-label="Retro system modules">
                <div className="mb-5 flex items-end justify-between gap-4">
                  <div><p className="mono text-[10px] uppercase tracking-[.16em] text-[#9a4734]">CHIP MODULES / ONE-TIME</p><h2 className="mt-1 text-2xl font-bold tracking-[-.05em] text-[#222b3a]">Pick a new voice</h2></div>
                  <span className="hidden text-xs text-[#77736d] sm:block">SNES SPC700 / S-DSP is part of the base studio.</span>
                </div>
                {filteredSystems.length ? <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{filteredSystems.map((system, index) => <SystemCard key={system.id} system={system} commerce={commerce} index={index} />)}</div> :
                  <div className="rounded-xl border border-dashed border-[#c8bead] px-6 py-12 text-center" data-testid="empty-systems"><p className="font-bold text-[#333a46]">No system modules match that search.</p><button onClick={() => setQuery("")} className="mt-2 text-sm font-semibold text-[#ba452e] underline">Clear search</button></div>}
                <p className="mono mt-5 text-[10px] uppercase tracking-wider text-[#89847a]">{paidSystems.length} available modules · prices supplied by the catalog</p>
              </section>
            ) : (
              <section className="py-7" aria-label="Sound packs">
                <div className="mb-4 flex items-end justify-between gap-4">
                  <div><p className="mono text-[10px] uppercase tracking-[.16em] text-[#9a4734]">SOUND PACKS / MIX AND MATCH</p><h2 className="mt-1 text-2xl font-bold tracking-[-.05em] text-[#222b3a]">Little boxes of sound</h2></div>
                  <span className="hidden text-xs text-[#77736d] sm:block">Free packs stay free. Paid packs are priced by the catalog.</span>
                </div>
                {filteredPacks.length ? <div className="rounded-xl border border-[#d7cec0] bg-[#fbf8f0] px-5 sm:px-7">{filteredPacks.map((pack) => <PackRow key={pack.id} pack={pack} commerce={commerce} />)}</div> :
                  <div className="rounded-xl border border-dashed border-[#c8bead] px-6 py-12 text-center" data-testid="empty-packs"><p className="font-bold text-[#333a46]">No packs in this view.</p><button onClick={() => { setQuery(""); setPackFilter("all"); }} className="mt-2 text-sm font-semibold text-[#ba452e] underline">Reset filters</button></div>}
              </section>
            )}
        {commerce.isSignedIn && <div className="mt-8 flex items-center gap-3 rounded-xl border border-[#d7cec0] bg-[#eee9dd] p-5 text-sm text-[#5d625f]">
          <Check size={18} className="shrink-0 text-[#4b795d]" /><p className="flex-1">Your collection is connected to your account. Restore is always available from this page.</p>
          <a href="/studio/" className="inline-flex shrink-0 items-center gap-1 font-bold text-[#b9432c] hover:underline" data-testid="link-return-studio">Studio <ArrowRight size={14} /></a>
        </div>}
      </div>
    </main>
  );
}
export default StorePage;
