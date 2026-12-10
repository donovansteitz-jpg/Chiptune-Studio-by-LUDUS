#!/usr/bin/env bash
set -euo pipefail

PK_TEST="pk_test_51Ukus1PCydsknqzs7tJfmqolCTEQTVD096gvGIF5gDl7mUlv2ROYssdeF8z4KJ7motvCwiPV7eRaED8cFjhpI46U00ji2fWf95"
SK_TEST="${STRIPE_SECRET_KEY:-REPLACE_WITH_STRIPE_TEST_SECRET_KEY}"

mkdir -p stripe-server artifacts/ghettochip-studio/src/lib

cat <<ENVEOF > stripe-server/.env
STRIPE_SECRET_KEY=${SK_TEST}
STRIPE_PUBLISHABLE_KEY=${PK_TEST}
STRIPE_WEBHOOK_SECRET=whsec_replace_from_stripe_cli
APP_URL=https://chiptune-studio.web.app
PORT=4242
ENVEOF

if [ ! -f .gitignore ] || ! grep -qxF "stripe-server/.env" .gitignore; then
  printf "\nstripe-server/.env\n" >> .gitignore
fi

cat <<'PKGEOF' > stripe-server/package.json
{
  "name": "ludus-stripe-server",
  "version": "1.0.0",
  "type": "module",
  "private": true,
  "scripts": {
    "start": "node server.js"
  },
  "dependencies": {
    "cors": "^2.8.5",
    "dotenv": "^16.4.7",
    "express": "^4.21.2",
    "stripe": "^17.7.0"
  }
}
PKGEOF

cat <<'SRVEOF' > stripe-server/server.js
import "dotenv/config";
import crypto from "crypto";
import cors from "cors";
import express from "express";
import Stripe from "stripe";

const app = express();
const port = Number(process.env.PORT || 4242);
const appUrl = process.env.APP_URL || "https://chiptune-studio.web.app";
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);

const CATALOG = {
  pack_100: { name: "Retro Sound Pack ($1.00)", unitAmount: 100, mode: "payment" },
  system_399: { name: "Console Engine Module ($3.99)", unitAmount: 399, mode: "payment" },
  pro_monthly: { name: "LUDUS Studio Pro Plan", unitAmount: 999, mode: "subscription" },
};

app.post(
  "/api/stripe/webhook",
  express.raw({ type: "application/json" }),
  (req, res) => {
    const sig = req.headers["stripe-signature"];
    const secret = process.env.STRIPE_WEBHOOK_SECRET;
    if (!secret || secret.startsWith("whsec_replace")) {
      return res.status(400).send("Set STRIPE_WEBHOOK_SECRET before verifying webhooks.");
    }
    let event;
    try {
      event = stripe.webhooks.constructEvent(req.body, sig, secret);
    } catch (err) {
      return res.status(400).send(`Webhook Error: ${err.message}`);
    }
    if (event.type === "checkout.session.completed") {
      console.log("Verified checkout.session.completed:", event.data.object.id, event.data.object.metadata);
    }
    res.json({ received: true });
  }
);

app.use(cors({ origin: [appUrl, "http://localhost:5173", "http://127.0.0.1:5173"] }));
app.use(express.json());

app.post("/api/stripe/create-checkout-session", async (req, res) => {
  try {
    const { itemKey, productSuite = "chiptune-studio", connectedAccountId } = req.body || {};
    const item = CATALOG[itemKey];
    if (!item) {
      return res.status(400).json({ error: "Unknown itemKey" });
    }

    const params = {
      mode: item.mode,
      automatic_tax: { enabled: true },
      line_items: [
        {
          price_data: {
            currency: "usd",
            product_data: {
              name: item.name,
              metadata: { suite: productSuite, itemKey },
            },
            unit_amount: item.unitAmount,
            ...(item.mode === "subscription" ? { recurring: { interval: "month" } } : {}),
          },
          quantity: 1,
        },
      ],
      metadata: { suite: productSuite, itemKey },
      success_url: `${appUrl}/?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${appUrl}/?checkout=canceled`,
    };

    if (connectedAccountId && item.mode === "payment") {
      params.payment_intent_data = {
        application_fee_amount: Math.round(item.unitAmount * 0.1),
        transfer_data: { destination: connectedAccountId },
      };
    }

    const session = await stripe.checkout.sessions.create(params, {
      idempotencyKey: crypto.randomUUID(),
    });

    res.json({ id: session.id, url: session.url });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.listen(port, () => {
  console.log(`LUDUS Stripe server running on http://localhost:${port}`);
});
SRVEOF

cat <<TSEOF > artifacts/ghettochip-studio/src/lib/stripe-client.ts
export const STRIPE_PUBLISHABLE_KEY = "${PK_TEST}";

export type SuiteId = "chiptune-studio" | "motionglyph-studio" | "argus-academy" | "digi-gps";
export type CatalogItemKey = "pack_100" | "system_399" | "pro_monthly";

export async function startLudusCheckout(opts: {
  apiBaseUrl: string;
  itemKey: CatalogItemKey;
  productSuite?: SuiteId;
  connectedAccountId?: string;
}): Promise<void> {
  const base = opts.apiBaseUrl.replace(/\/$/, "");
  const res = await fetch(\`\${base}/api/stripe/create-checkout-session\`, {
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
TSEOF

echo "Created stripe-server/ (.env, package.json, server.js) and src/lib/stripe-client.ts"
