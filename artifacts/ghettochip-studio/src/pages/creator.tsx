import { useEffect, useRef, useState } from "react";
import { BadgeCheck, ShieldAlert, Store } from "lucide-react";
import { BrandStamp } from "@/components/site-shell";
import {
  createEmbeddedAccountSession,
  getConnectApiBase,
} from "@/lib/ludus-connect-client";

declare global {
  interface Window {
    StripeConnect?: {
      init: (opts: {
        publishableKey: string;
        fetchClientSecret: () => Promise<string>;
        appearance?: Record<string, unknown>;
      }) => {
        create: (component: string) => HTMLElement & {
          setOnExit?: (cb: () => void | Promise<void>) => void;
        };
      };
    };
  }
}

function CreatorPage() {
  const [userId, setUserId] = useState("demo-seller");
  const [displayName, setDisplayName] = useState("LUDUS Audio Creator");
  const [email, setEmail] = useState("creator@ludus-soft.web.app");
  const [accountId, setAccountId] = useState<string | null>(null);
  const [cardStatus, setCardStatus] = useState<string>("unrequested");
  const [dueReqs, setDueReqs] = useState<string[]>([]);
  const [statusMsg, setStatusMsg] = useState<string>("");
  const [errorMsg, setErrorMsg] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(false);

  const bannerRef = useRef<HTMLDivElement | null>(null);
  const onboardingRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (document.querySelector('script[src="https://connect-js.stripe.com/v1.0/connect.js"]')) {
      return;
    }
    const script = document.createElement("script");
    script.src = "https://connect-js.stripe.com/v1.0/connect.js";
    script.async = true;
    document.body.appendChild(script);
  }, []);

  async function refreshStatus(activeDemoUser = userId) {
    const base = getConnectApiBase();
    if (!base) return;
    try {
      const res = await fetch(`${base}/api/connect/accounts/status`, {
        headers: { "x-demo-user-id": activeDemoUser },
        credentials: "include",
      });
      const data = await res.json();
      if (res.ok && data.seller) {
        setAccountId(data.seller.stripeAccountId);
        setCardStatus(data.cardPaymentsStatus || "unrequested");
        setDueReqs(Array.isArray(data.requirementsCurrentlyDue) ? data.requirementsCurrentlyDue : []);
      }
    } catch {
      // Ignore transient network errors during background refresh
    }
  }

  async function handleStartOnboarding() {
    setErrorMsg("");
    setStatusMsg("");
    setLoading(true);
    try {
      const session = await createEmbeddedAccountSession({
        email,
        displayName,
        country: "US",
        demoUserId: userId,
      });
      setAccountId(session.stripeAccountId);

      if (!window.StripeConnect) {
        throw new Error("Stripe Connect.js is still loading. Try again in a second.");
      }

      const instance = window.StripeConnect.init({
        publishableKey: session.publishableKey,
        fetchClientSecret: async () => session.clientSecret,
        appearance: {
          variables: {
            colorPrimary: "#c7442c",
            colorBackground: "#fbf8f0",
            colorText: "#222b3a",
            borderRadius: "6px",
          },
        },
      });

      if (bannerRef.current) {
        bannerRef.current.innerHTML = "";
        bannerRef.current.appendChild(instance.create("notification-banner"));
      }
      if (onboardingRef.current) {
        onboardingRef.current.innerHTML = "";
        const onboardingEl = instance.create("account-onboarding");
        if (typeof onboardingEl.setOnExit === "function") {
          onboardingEl.setOnExit(async () => {
            await refreshStatus(userId);
            setStatusMsg("Onboarding exited — refreshed card_payments capability status.");
          });
        }
        onboardingRef.current.appendChild(onboardingEl);
      }

      await refreshStatus(userId);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to initialize embedded onboarding.");
    } finally {
      setLoading(false);
    }
  }

  const isActive = cardStatus === "active";

  return (
    <main className="grain min-h-[100dvh]">
      <section className="border-b border-[#d7cec0] bg-[#eee9dd]">
        <div className="mx-auto max-w-7xl px-5 py-10 sm:px-8 sm:py-14">
          <BrandStamp label="LUDUS CONNECT · ACCOUNTS V2" />
          <h1 className="mt-3 text-4xl font-bold tracking-[-.06em] text-[#222b3a] sm:text-6xl">
            Creator &amp; DLC <span className="text-[#c7442c]">Onboarding.</span>
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-[#62666a] sm:text-base">
            Onboard connected accounts with embedded <code>account_onboarding</code> and{" "}
            <code>notification_banner</code> components for Chiptune Studio, Motionglyph Studio,
            Argus Academy, and Digi-GPS. Direct charges unlock once{" "}
            <code>configuration.merchant.capabilities.card_payments.status</code> is{" "}
            <code>active</code>.
          </p>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-5 py-10 sm:px-8">
        <div className="rounded-xl border border-[#d7cec0] bg-[#fbf8f0] p-6">
          <div className="grid gap-4 sm:grid-cols-3">
            <label className="block text-xs font-semibold text-[#222b3a]">
              Creator ID (Sandbox Header)
              <input
                value={userId}
                onChange={(e) => setUserId(e.target.value)}
                className="mt-1 w-full rounded-md border border-[#cfc5b7] bg-white px-3 py-2 text-sm text-[#222b3a]"
              />
            </label>
            <label className="block text-xs font-semibold text-[#222b3a]">
              Display Name
              <input
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="mt-1 w-full rounded-md border border-[#cfc5b7] bg-white px-3 py-2 text-sm text-[#222b3a]"
              />
            </label>
            <label className="block text-xs font-semibold text-[#222b3a]">
              Contact Email
              <input
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-1 w-full rounded-md border border-[#cfc5b7] bg-white px-3 py-2 text-sm text-[#222b3a]"
              />
            </label>
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => void handleStartOnboarding()}
              disabled={loading}
              className="inline-flex min-h-11 items-center gap-2 rounded-md bg-[#c7442c] px-4 text-sm font-bold text-[#fff9e9] transition hover:bg-[#a93623] disabled:opacity-50"
            >
              <Store size={16} />
              {loading ? "Starting session…" : "Start Embedded Onboarding"}
            </button>
            <button
              type="button"
              onClick={() => void refreshStatus(userId)}
              className="inline-flex min-h-11 items-center gap-2 rounded-md border border-[#222b3a] px-4 text-sm font-bold text-[#222b3a] transition hover:bg-[#222b3a] hover:text-white"
            >
              Check Capability Status
            </button>
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-[#e0d8ca] pt-4 text-xs">
            {isActive ? (
              <span className="inline-flex items-center gap-1.5 rounded bg-[#e5efe4] px-2.5 py-1 font-bold text-[#315942]">
                <BadgeCheck size={14} /> card_payments: active
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded bg-[#f9e8e2] px-2.5 py-1 font-bold text-[#8b3226]">
                <ShieldAlert size={14} /> card_payments: {cardStatus}
              </span>
            )}
            {accountId && (
              <span className="mono text-[#5e6269]">
                Account: <strong>{accountId}</strong>
              </span>
            )}
            {dueReqs.length > 0 && (
              <span className="text-[#8b3226]">Due requirements: {dueReqs.join(", ")}</span>
            )}
          </div>

          {statusMsg && <p className="mt-3 text-xs font-medium text-[#315942]">{statusMsg}</p>}
          {errorMsg && (
            <p className="mt-3 rounded-md border border-[#e3b2a7] bg-[#f9e8e2] px-3 py-2 text-xs text-[#8b3226]">
              {errorMsg}
            </p>
          )}

          <div ref={bannerRef} className="mt-5" />
          <div ref={onboardingRef} className="mt-5" />
        </div>
      </section>
    </main>
  );
}

export default CreatorPage;
