import { useEffect, useRef, useState } from "react";
import { Lock, ShieldCheck, X } from "lucide-react";
import {
  createDirectChargeIntent,
  fetchServerEntitlements,
} from "@/lib/ludus-connect-client";

declare global {
  interface Window {
    Stripe?: (
      publishableKey: string,
      options?: { stripeAccount?: string }
    ) => {
      elements: (opts: {
        clientSecret: string;
        appearance?: Record<string, unknown>;
      }) => {
        create: (type: "payment") => {
          mount: (el: HTMLElement) => void;
          unmount: () => void;
        };
      };
      confirmPayment: (opts: {
        elements: unknown;
        confirmParams: { return_url: string };
        redirect: "if_required";
      }) => Promise<{ error?: { message?: string } }>;
    };
  }
}

export interface CheckoutModalItem {
  id: string;
  title: string;
  priceCents: number;
  suite?: string;
}

export function ConnectCheckoutModal({
  item,
  demoUserId = "demo-buyer",
  onClose,
  onSuccess,
}: {
  item: CheckoutModalItem | null;
  demoUserId?: string;
  onClose: () => void;
  onSuccess: (unlockedItemIds: string[]) => void;
}) {
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const mountRef = useRef<HTMLDivElement | null>(null);
  const stripeRef = useRef<ReturnType<NonNullable<Window["Stripe"]>> | null>(null);
  const elementsRef = useRef<unknown>(null);

  useEffect(() => {
    if (!item) return;
    const checkoutItem = item;
    let cancelled = false;

    async function setup() {
      setErrorMsg("");
      setLoading(true);
      try {
        if (!window.Stripe) {
          await new Promise<void>((resolve, reject) => {
            const existing = document.querySelector('script[src="https://js.stripe.com/v3/"]');
            if (existing) {
              existing.addEventListener("load", () => resolve(), { once: true });
              return;
            }
            const s = document.createElement("script");
            s.src = "https://js.stripe.com/v3/";
            s.async = true;
            s.onload = () => resolve();
            s.onerror = () => reject(new Error("Failed to load Stripe.js"));
            document.body.appendChild(s);
          });
        }

        const intent = await createDirectChargeIntent(checkoutItem.id, demoUserId);
        if (cancelled || !window.Stripe) return;

        // Direct charge: initialize Stripe.js scoped to the connected seller account
        const stripeInstance = window.Stripe(intent.publishableKey, {
          stripeAccount: intent.stripeAccountId,
        });
        const elements = stripeInstance.elements({
          clientSecret: intent.clientSecret,
          appearance: {
            variables: {
              colorPrimary: "#c7442c",
              colorBackground: "#ffffff",
              colorText: "#222b3a",
              borderRadius: "6px",
            },
          },
        });

        stripeRef.current = stripeInstance;
        elementsRef.current = elements;

        const paymentElement = elements.create("payment");
        if (mountRef.current) {
          mountRef.current.innerHTML = "";
          paymentElement.mount(mountRef.current);
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            err instanceof Error ? err.message : "Unable to initialize Stripe checkout."
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void setup();
    return () => {
      cancelled = true;
    };
  }, [item, demoUserId]);

  if (!item) return null;

  async function handleConfirm() {
    if (!stripeRef.current || !elementsRef.current || !item) return;
    setSubmitting(true);
    setErrorMsg("");
    try {
      const { error } = await stripeRef.current.confirmPayment({
        elements: elementsRef.current,
        confirmParams: {
          return_url: `${window.location.origin}/store?checkout=success`,
        },
        redirect: "if_required",
      });

      if (error) {
        setErrorMsg(error.message || "Payment was declined.");
        return;
      }

      // Poll entitlements briefly to allow webhook fulfillment to commit
      let unlockedIds: string[] = [item.id];
      for (let i = 0; i < 4; i++) {
        await new Promise((r) => setTimeout(r, 750));
        const ents = await fetchServerEntitlements(demoUserId);
        if (ents.length > 0) {
          unlockedIds = ents.map((e) => e.itemId);
          break;
        }
      }

      onSuccess(unlockedIds);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Payment confirmation failed.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Checkout ${item.title}`}
    >
      <div className="w-full max-w-md rounded-xl border border-[#222b3a] bg-[#fbf8f0] p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-[#d7cec0] pb-4">
          <div>
            <div className="mono text-[11px] font-bold uppercase tracking-[0.12em] text-[#c7442c]">
              LUDUS DIRECT CHECKOUT
            </div>
            <h3 className="mt-1 text-lg font-bold text-[#222b3a]">{item.title}</h3>
            <p className="mt-0.5 text-xs text-[#62666a]">
              Total due: <strong>${(item.priceCents / 100).toFixed(2)} USD</strong>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close checkout"
            className="rounded-md p-1.5 text-[#5e6269] hover:bg-[#e9e3d7] hover:text-[#222b3a]"
          >
            <X size={18} />
          </button>
        </div>

        <div className="mt-4">
          {loading && (
            <p className="py-6 text-center text-xs text-[#62666a]">
              Initializing secure Stripe Payment Element…
            </p>
          )}
          <div ref={mountRef} />
          {errorMsg && (
            <p className="mt-3 rounded-md border border-[#e3b2a7] bg-[#f9e8e2] px-3 py-2 text-xs text-[#8b3226]">
              {errorMsg}
            </p>
          )}
        </div>

        <div className="mt-5 flex items-center justify-between gap-3 border-t border-[#d7cec0] pt-4">
          <span className="inline-flex items-center gap-1.5 text-[11px] text-[#62666a]">
            <ShieldCheck size={14} className="text-[#315942]" /> Direct charge via Stripe Connect
          </span>
          <button
            type="button"
            onClick={() => void handleConfirm()}
            disabled={loading || submitting || Boolean(errorMsg && !stripeRef.current)}
            className="inline-flex min-h-10 items-center gap-2 rounded-md bg-[#c7442c] px-4 text-xs font-bold text-[#fff9e9] transition hover:bg-[#a93623] disabled:opacity-50"
          >
            <Lock size={13} />
            {submitting ? "Processing…" : `Pay $${(item.priceCents / 100).toFixed(2)}`}
          </button>
        </div>
      </div>
    </div>
  );
}
