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
