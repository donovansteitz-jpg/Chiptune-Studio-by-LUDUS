import express, { Router, type IRouter } from "express";
import type Stripe from "stripe";
import { verifyAndGrantCheckoutSession } from "../lib/dlc-checkout";
import { getStripeSync } from "../lib/stripeClient";

const router: IRouter = Router();

router.post(
  "/webhook",
  express.raw({ type: "application/json" }),
  async (req, res): Promise<void> => {
    const signature = req.headers["stripe-signature"];
    if (!signature || !Buffer.isBuffer(req.body)) {
      res.status(400).json({ error: "Missing Stripe signature or raw request body." });
      return;
    }

    try {
      const stripeSync = await getStripeSync();
      await stripeSync.processWebhook(
        req.body,
        Array.isArray(signature) ? signature[0] : signature,
      );

      const event = JSON.parse(req.body.toString("utf8")) as Stripe.Event;
      if (
        event.type === "checkout.session.completed" ||
        event.type === "checkout.session.async_payment_succeeded"
      ) {
        const session = event.data.object as Stripe.Checkout.Session;
        const userId = session.client_reference_id || session.metadata?.user_id;
        if (userId && session.payment_status === "paid") {
          await verifyAndGrantCheckoutSession(session.id, userId);
        }
      }

      res.json({ received: true });
    } catch (error) {
      req.log.warn({ err: error }, "Stripe webhook verification failed");
      res.status(400).json({ error: "Stripe webhook verification failed." });
    }
  },
);

export default router;
