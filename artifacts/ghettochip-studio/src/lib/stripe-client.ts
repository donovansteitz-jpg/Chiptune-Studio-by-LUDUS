export const STRIPE_PUBLISHABLE_KEY = "pk_test_51Ukus1PCydsknqzs7tJfmqolCTEQTVD096gvGIF5gDl7mUlv2ROYssdeF8z4KJ7motvCwiPV7eRaED8cFjhpI46U00ji2fWf95";

export type SuiteId = "chiptune-studio" | "motionglyph-studio" | "argus-academy" | "digi-gps";
export type CatalogItemKey = "pack_100" | "system_399" | "pro_monthly";

export async function startLudusCheckout(opts: {
  apiBaseUrl: string;
  itemKey: CatalogItemKey;
  productSuite?: SuiteId;
  connectedAccountId?: string;
}): Promise<void> {
  const base = opts.apiBaseUrl.replace(/\/$/, "");
  const res = await fetch(`${base}/api/stripe/create-checkout-session`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      itemKey: opts.itemKey,
      productSuite: opts.productSuite ?? "chiptune-studio",
      connectedAccountId: opts.connectedAccountId,
    }),
  });
  const data = await res.json();
  if (!res.ok || !data.url) {
    throw new Error(data.error || "Failed to start Stripe Checkout");
  }
  window.location.assign(data.url);
}
