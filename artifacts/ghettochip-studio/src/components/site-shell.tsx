import { AudioLines, Music2 } from "lucide-react";
import { Link } from "wouter";

export function Header() {
  return (
    <header className="relative z-30 border-b border-[#d7cec0] bg-[#f8f5ec]/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-5 py-3 sm:px-8">
        <Link href="/" className="flex shrink-0 items-center gap-2.5 text-[#222b3a]" data-testid="link-home">
          <span className="grid h-9 w-9 place-items-center rounded-lg bg-[#c7442c] font-mono text-xs font-bold text-[#fff8e8]">CT</span>
          <span className="text-sm font-bold tracking-[-.04em] sm:text-base">CHIPTUNE <span className="mono text-[10px] font-normal tracking-[.12em] text-[#77766f]">STUDIO</span></span>
        </Link>
        <nav className="flex items-center gap-1 sm:gap-2" aria-label="Main navigation">
          <Link href="/store" className="rounded-md px-3 py-2 text-sm font-semibold text-[#5e6269] transition hover:bg-[#e9e3d7] hover:text-[#222b3a]" data-testid="link-store">Store</Link>
          <Link href="/kaios" className="rounded-md px-3 py-2 text-sm font-semibold text-[#5e6269] transition hover:bg-[#e9e3d7] hover:text-[#222b3a]" data-testid="link-kaios">KaiOS</Link>
          <a href="/studio/" aria-label="Open studio" className="ml-1 flex items-center gap-2 rounded-md bg-[#222b3a] px-3 py-2 text-sm font-semibold text-[#fff8e8] transition hover:bg-[#344257]" data-testid="link-open-studio">
            <span className="hidden sm:inline">Open studio</span><AudioLines size={15} />
          </a>
        </nav>
      </div>
    </header>
  );
}

export function BrandStamp({ label = "SOUND MODULE" }: { label?: string }) {
  return <span className="mono inline-flex items-center gap-2 text-[10px] font-medium uppercase tracking-[.16em] text-[#a34632]"><Music2 size={13} />{label}</span>;
}
