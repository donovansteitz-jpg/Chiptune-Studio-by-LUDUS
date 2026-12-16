import { useMemo, useState } from "react";
import { ArrowRight, Check, RefreshCw, Search, ShoppingBag, SlidersHorizontal } from "lucide-react";
import { PackRow, SystemCard } from "@/components/product-card";
import { BrandStamp } from "@/components/site-shell";
import { useDlcCatalog } from "@/hooks/use-dlc-catalog";

function StorePage() {
  const { catalog } = useDlcCatalog();
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<"systems" | "packs">("systems");
  const systems = catalog.data?.systems ?? [];
  const packs = catalog.data?.packs ?? [];
  const search = query.trim().toLowerCase();
  const filteredSystems = useMemo(
    () =>
      systems.filter((item) =>
        `${item.name} ${item.manufacturer} ${item.chipsets.join(" ")}`.toLowerCase().includes(search),
      ),
    [systems, search],
  );
  const filteredPacks = useMemo(
    () =>
      packs.filter((item) =>
        `${item.name} ${item.description} ${item.game} ${item.systemName ?? ""}`.toLowerCase().includes(search),
      ),
    [packs, search],
  );

  return (
    <main className="grain min-h-[100dvh]">
      <section className="border-b border-[#d7cec0] bg-[#eee9dd]">
        <div className="mx-auto max-w-7xl px-5 pb-9 pt-10 sm:px-8 sm:pb-12 sm:pt-14">
          <div className="flex flex-col justify-between gap-7 lg:flex-row lg:items-end">
            <div className="max-w-2xl">
              <BrandStamp label="CHIPTUNE SOUND DEPARTMENT" />
              <h1 className="mt-4 text-5xl font-bold leading-[.9] tracking-[-.075em] text-[#222b3a] sm:text-7xl">The parts<br />that make it <span className="text-[#c7442c]">yours.</span></h1>
              <p className="mt-5 max-w-xl text-sm leading-6 text-[#65676b] sm:text-base">Bring another console's character into the room, or pick a sound pack for the next loop. Everything is included. There is no account and no checkout.</p>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:min-w-[350px]">
              <div className="rounded-lg border border-[#d7cec0] bg-[#fbf8f0] p-4"><span className="mono text-[9px] uppercase tracking-[.15em] text-[#8b8072]">Systems in catalog</span><strong className="mt-1 block text-2xl text-[#222b3a]" data-testid="text-system-count">{systems.length}</strong></div>
              <div className="rounded-lg border border-[#d7cec0] bg-[#fbf8f0] p-4"><span className="mono text-[9px] uppercase tracking-[.15em] text-[#8b8072]">Sound packs</span><strong className="mt-1 block text-2xl text-[#222b3a]" data-testid="text-pack-count">{packs.length}</strong></div>
              <div className="col-span-2 rounded-lg border border-[#a9c0a9] bg-[#e5efe4] p-4"><span className="mono text-[9px] uppercase tracking-[.15em] text-[#45684c]">Price</span><strong className="mt-1 flex items-center gap-2 text-2xl text-[#315942]"><Check size={20} /> Everything included</strong></div>
            </div>
          </div>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <label className="flex min-h-11 flex-1 items-center gap-3 rounded-md border border-[#cfc5b7] bg-[#fbf8f0] px-3 text-[#74716a]">
              <Search size={17} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Find a chip, game, or sound..." className="w-full bg-transparent text-sm text-[#222b3a] outline-none placeholder:text-[#999289]" data-testid="input-search-catalog" />
            </label>
            <a href="/studio/" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-[#222b3a] px-4 text-sm font-semibold text-[#222b3a] transition hover:bg-[#222b3a] hover:text-white" data-testid="link-store-open-studio">Open the workstation <ArrowRight size={15} /></a>
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-7xl px-5 py-8 sm:px-8 sm:py-12">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#d7cec0] pb-4">
          <div className="flex gap-1 rounded-lg bg-[#e9e3d7] p-1">
            <button onClick={() => setTab("systems")} className={`rounded-md px-4 py-2 text-sm font-bold transition ${tab === "systems" ? "bg-[#fbf8f0] text-[#222b3a] shadow-sm" : "text-[#77736d]"}`} data-testid="tab-systems"><SlidersHorizontal size={14} className="mr-2 inline" />Systems <span className="mono ml-1 text-[10px]">{systems.length}</span></button>
            <button onClick={() => setTab("packs")} className={`rounded-md px-4 py-2 text-sm font-bold transition ${tab === "packs" ? "bg-[#fbf8f0] text-[#222b3a] shadow-sm" : "text-[#77736d]"}`} data-testid="tab-packs"><ShoppingBag size={14} className="mr-2 inline" />Packs <span className="mono ml-1 text-[10px]">{packs.length}</span></button>
          </div>
        </div>

        {catalog.isLoading ? <div className="grid gap-4 py-7 md:grid-cols-2 xl:grid-cols-3">{[0, 1, 2].map((i) => <div key={i} className="h-64 animate-pulse rounded-xl bg-[#e6e0d4]" />)}</div> :
          catalog.isError ? <div className="my-8 rounded-xl border border-[#e3b2a7] bg-[#f9e8e2] p-7 text-[#8b3226]" role="alert" data-testid="error-catalog"><h2 className="font-bold">Catalog unavailable</h2><p className="mt-2 text-sm">We couldn't load systems and packs. The studio still works without them.</p><button onClick={() => void catalog.refetch()} className="mt-4 inline-flex items-center gap-2 rounded-md border border-[#b9503c] px-3 py-2 text-sm font-semibold" data-testid="button-retry-catalog">Try again <RefreshCw size={14} /></button></div> :
            tab === "systems" ? (
              <section className="py-7" aria-label="Retro system modules">
                <div className="mb-5 flex items-end justify-between gap-4">
                  <div><p className="mono text-[10px] uppercase tracking-[.16em] text-[#9a4734]">CHIP MODULES / ALL INCLUDED</p><h2 className="mt-1 text-2xl font-bold tracking-[-.05em] text-[#222b3a]">Pick a voice</h2></div>
                  <span className="hidden text-xs text-[#77736d] sm:block">Every module opens in the same studio.</span>
                </div>
                {filteredSystems.length ? <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{filteredSystems.map((system, index) => <SystemCard key={system.id} system={system} index={index} />)}</div> :
                  <div className="rounded-xl border border-dashed border-[#c8bead] px-6 py-12 text-center" data-testid="empty-systems"><p className="font-bold text-[#333a46]">No system modules match that search.</p><button onClick={() => setQuery("")} className="mt-2 text-sm font-semibold text-[#ba452e] underline">Clear search</button></div>}
              </section>
            ) : (
              <section className="py-7" aria-label="Sound packs">
                <div className="mb-4 flex items-end justify-between gap-4">
                  <div><p className="mono text-[10px] uppercase tracking-[.16em] text-[#9a4734]">SOUND PACKS / MIX AND MATCH</p><h2 className="mt-1 text-2xl font-bold tracking-[-.05em] text-[#222b3a]">Little boxes of sound</h2></div>
                  <span className="hidden text-xs text-[#77736d] sm:block">Every pack is free to use.</span>
                </div>
                {filteredPacks.length ? <div className="rounded-xl border border-[#d7cec0] bg-[#fbf8f0] px-5 sm:px-7">{filteredPacks.map((pack) => <PackRow key={pack.id} pack={pack} />)}</div> :
                  <div className="rounded-xl border border-dashed border-[#c8bead] px-6 py-12 text-center" data-testid="empty-packs"><p className="font-bold text-[#333a46]">No packs in this view.</p><button onClick={() => setQuery("")} className="mt-2 text-sm font-semibold text-[#ba452e] underline">Clear search</button></div>}
              </section>
            )}
        <div className="mt-8 flex items-center gap-3 rounded-xl border border-[#d7cec0] bg-[#eee9dd] p-5 text-sm text-[#5d625f]">
          <Check size={18} className="shrink-0 text-[#4b795d]" /><p className="flex-1">Catalog contents open in the browser workstation. Nothing is locked and nothing is stored on an account.</p>
          <a href="/studio/" className="inline-flex shrink-0 items-center gap-1 font-bold text-[#b9432c] hover:underline" data-testid="link-return-studio">Studio <ArrowRight size={14} /></a>
        </div>
      </div>
    </main>
  );
}
export default StorePage;
