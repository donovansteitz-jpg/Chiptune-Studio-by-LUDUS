import { useEffect, useRef, useState } from "react";
import { useAuth, useClerk } from "@clerk/react";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowRight, BadgeCheck, CircleAlert, LogIn, Music2, RefreshCw, ShoppingBag } from "lucide-react";
import { Link, useLocation } from "wouter";
import {
  getGetDlcEntitlementsQueryKey,
  getGetDlcOverviewQueryKey,
  useConfirmDlcCheckout,
} from "@workspace/api-client-react";

const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

export function Header() {
  const { isLoaded, isSignedIn } = useAuth();
  const { signOut } = useClerk();
  const [, setLocation] = useLocation();
  return (
    <header className="relative z-30 border-b border-[#d7cec0] bg-[#f8f5ec]/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-5 py-3 sm:px-8">
        <Link href="/" className="flex shrink-0 items-center gap-2.5 text-[#222b3a]" data-testid="link-home">
          <span className="grid h-9 w-9 place-items-center rounded-lg bg-[#c7442c] font-mono text-xs font-bold text-[#fff8e8]">GC</span>
          <span className="text-sm font-bold tracking-[-.04em] sm:text-base">GHETTOCHIP <span className="mono text-[10px] font-normal tracking-[.12em] text-[#77766f]">STUDIO</span></span>
        </Link>
        <nav className="flex items-center gap-1 sm:gap-2" aria-label="Main navigation">
          <Link href="/store" className="rounded-md px-3 py-2 text-sm font-semibold text-[#5e6269] transition hover:bg-[#e9e3d7] hover:text-[#222b3a]" data-testid="link-store">Store</Link>
          <Link href="/kaios" className="rounded-md px-3 py-2 text-sm font-semibold text-[#5e6269] transition hover:bg-[#e9e3d7] hover:text-[#222b3a]" data-testid="link-kaios">KaiOS</Link>
          {isLoaded && isSignedIn ? (
            <button onClick={() => signOut({ redirectUrl: basePath || "/" })} className="ml-1 flex items-center gap-2 rounded-md border border-[#d7cec0] px-3 py-2 text-sm font-semibold text-[#222b3a] transition hover:bg-[#e9e3d7]" data-testid="button-sign-out">
              <span className="hidden sm:inline">Sign out</span><LogIn size={15} className="rotate-180" />
            </button>
          ) : (
            <Link href="/sign-in" className="ml-1 flex items-center gap-2 rounded-md bg-[#222b3a] px-3 py-2 text-sm font-semibold text-[#fff8e8] transition hover:bg-[#344257]" data-testid="link-sign-in">
              <span className="hidden sm:inline">{isLoaded ? "Sign in" : "Account"}</span><LogIn size={15} />
            </Link>
          )}
        </nav>
      </div>
    </header>
  );
}

type PaymentState =
  | { kind: "pending"; message: string }
  | { kind: "success"; message: string }
  | { kind: "error"; message: string }
  | { kind: "cancelled"; message: string };

export function PaymentNotice() {
  const { mutate } = useConfirmDlcCheckout();
  const mutateRef = useRef(mutate);
  mutateRef.current = mutate;
  const client = useQueryClient();
  const [state, setState] = useState<PaymentState | null>(null);
  const [attempt, setAttempt] = useState(0);
  const lastSession = useRef("");
  const params = new URLSearchParams(window.location.search);
  const sessionId = params.get("session_id");
  const result = params.get("checkout");

  useEffect(() => {
    if (result === "cancelled") {
      setState({ kind: "cancelled", message: "Checkout was cancelled. Your collection has not changed." });
      return;
    }
    if (result !== "success" || !sessionId || (lastSession.current === sessionId && attempt === 0)) return;
    lastSession.current = sessionId;
    setState({ kind: "pending", message: "Checking your receipt with the payment server…" });
    mutateRef.current(
      { data: { sessionId } },
      {
        onSuccess: (receipt) => {
          if (!receipt.verified) {
            setState({ kind: "error", message: "The payment could not be verified. Nothing has been unlocked." });
            return;
          }
          client.setQueryData(getGetDlcEntitlementsQueryKey(), receipt.entitlements);
          void client.invalidateQueries({ queryKey: getGetDlcEntitlementsQueryKey() });
          void client.invalidateQueries({ queryKey: getGetDlcOverviewQueryKey() });
          setState({ kind: "success", message: "Payment verified. Your new sound is unlocked." });
        },
        onError: () => setState({ kind: "error", message: "We couldn't verify that payment just yet. Try checking again." }),
      },
    );
  }, [attempt, client, result, sessionId]);

  if (!state) return null;
  const style = state.kind === "success" ? "border-[#96b49d] bg-[#e5efe4] text-[#315942]" :
    state.kind === "error" ? "border-[#e3b2a7] bg-[#f9e8e2] text-[#8b3226]" :
      state.kind === "pending" ? "border-[#d9c581] bg-[#f9f1d9] text-[#655321]" :
        "border-[#d7cec0] bg-[#f8f5ec] text-[#5e6269]";
  return (
    <div className={`border-b px-5 py-3 ${style}`} role="status" data-testid={`status-payment-${state.kind}`}>
      <div className="mx-auto flex max-w-7xl items-center gap-3 text-sm">
        {state.kind === "success" ? <BadgeCheck size={17} /> : state.kind === "error" ? <CircleAlert size={17} /> : <ShoppingBag size={17} />}
        <span className="flex-1">{state.message}</span>
        {state.kind === "error" && sessionId && <button className="inline-flex items-center gap-1 font-semibold underline" onClick={() => setAttempt((v) => v + 1)} data-testid="button-retry-confirm"><RefreshCw size={14} /> Check again</button>}
        {state.kind === "success" && <a href="/studio/" className="inline-flex items-center gap-1 font-semibold underline" data-testid="link-open-studio">Open studio <ArrowRight size={14} /></a>}
      </div>
    </div>
  );
}

export function BrandStamp({ label = "SOUND MODULE" }: { label?: string }) {
  return <span className="mono inline-flex items-center gap-2 text-[10px] font-medium uppercase tracking-[.16em] text-[#a34632]"><Music2 size={13} />{label}</span>;
}

