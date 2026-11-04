import { and, eq, inArray } from "drizzle-orm";
import { Router, type IRouter, type Request, type Response } from "express";
import { getAuth } from "@clerk/express";
import {
  ConfirmDlcCheckoutBody,
  ConfirmDlcCheckoutResponse,
  CreateDlcCheckoutBody,
  CreateDlcCheckoutResponse,
  GetDlcCatalogResponse,
  GetDlcEntitlementsResponse,
  GetDlcOverviewResponse,
} from "@workspace/api-zod";
import { db, dlcEntitlementsTable } from "@workspace/db";
import {
  freeSoundPackIds,
  getCatalogProduct,
  isPurchasable,
  retroSystems,
  soundPacks,
  type ProductType,
} from "../lib/dlc-catalog";
import { restoreDlcEntitlements, userOwnsProduct } from "../lib/dlc-entitlements";
import { verifyAndGrantCheckoutSession } from "../lib/dlc-checkout";
import { getStripeCredentials, getUncachableStripeClient } from "../lib/stripeClient";

const router: IRouter = Router();

function authenticatedUserId(req: Request, res: Response): string | null {
  const userId = getAuth(req).userId;
  if (!userId) {
    res.status(401).json({ error: "Sign in to access your purchases." });
    return null;
  }
  return userId;
}

async function readEntitlements(userId: string) {
  return restoreDlcEntitlements(userId);
}

router.get("/dlc/catalog", (_req, res): void => {
  const response = GetDlcCatalogResponse.parse({
    systems: retroSystems,
    packs: soundPacks,
  });
  res.json(response);
});

router.get("/config", async (req, res): Promise<void> => {
  let stripePublishableKey = process.env.VITE_STRIPE_PUBLISHABLE_KEY || "";
  try {
    const credentials = await getStripeCredentials();
    stripePublishableKey = credentials.publishableKey || stripePublishableKey;
  } catch (error) {
    req.log.warn({ err: error }, "Stripe publishable key is unavailable");
  }

  res.json({
    clerkPublishableKey:
      process.env.VITE_CLERK_PUBLISHABLE_KEY ||
      process.env.CLERK_PUBLISHABLE_KEY ||
      "",
    clerkProxyUrl: process.env.VITE_CLERK_PROXY_URL || "",
    stripePublishableKey,
  });
});

router.get("/dlc/entitlements", async (req, res): Promise<void> => {
  const userId = authenticatedUserId(req, res);
  if (!userId) return;
  const entitlements = await readEntitlements(userId);
  res.json(GetDlcEntitlementsResponse.parse(entitlements));
});

router.get("/entitlements", async (req, res): Promise<void> => {
  const userId = authenticatedUserId(req, res);
  if (!userId) return;
  const entitlements = await readEntitlements(userId);
  res.json({ ...entitlements, entitlements: entitlements.packIds });
});

router.get("/dlc/overview", async (req, res): Promise<void> => {
  const userId = authenticatedUserId(req, res);
  if (!userId) return;

  const entitlements = await readEntitlements(userId);
  const purchasableSystems = retroSystems.filter((system) => !system.baseIncluded);
  const purchasablePacks = soundPacks;
  res.json(
    GetDlcOverviewResponse.parse({
      systemCount: purchasableSystems.length,
      ownedSystemCount: purchasableSystems.filter((system) =>
        entitlements.systemIds.includes(system.id),
      ).length,
      packCount: purchasablePacks.length,
      ownedPackCount: purchasablePacks.filter((pack) =>
        entitlements.packIds.includes(pack.id),
      ).length,
    }),
  );
});

router.post("/dlc/checkout", async (req, res): Promise<void> => {
  const userId = authenticatedUserId(req, res);
  if (!userId) return;

  let productType: ProductType;
  let productId: string;
  const parsed = CreateDlcCheckoutBody.safeParse(req.body);
  if (parsed.success) {
    productType = parsed.data.productType;
    productId = parsed.data.productId;
  } else if (typeof req.body?.packId === "string") {
    // Retain compatibility with the imported studio's existing DLC button.
    productType = "sound_pack";
    productId = req.body.packId;
  } else {
    res.status(400).json({ error: "Choose a valid system or sound pack." });
    return;
  }

  const product = getCatalogProduct(productType, productId);
  if (!product) {
    res.status(404).json({ error: "That system or sound pack is not in the catalog." });
    return;
  }
  if (!isPurchasable(product)) {
    res.status(400).json({ error: "This item is included or complimentary." });
    return;
  }
  if (await userOwnsProduct(userId, productId, productType)) {
    res.status(409).json({ error: "This item is already unlocked." });
    return;
  }

  const stripe = await getUncachableStripeClient();
  const prices = await stripe.prices.list({
    active: true,
    type: "one_time",
    limit: 100,
  });
  const price = prices.data.find(
    (candidate) =>
      candidate.active &&
      candidate.currency === "usd" &&
      candidate.unit_amount === product.priceCents &&
      candidate.metadata.ghettochip_product_id === productId,
  );
  if (!price) {
    res.status(503).json({
      error: "This item is not configured for checkout yet. Please try again later.",
    });
    return;
  }

  const origin = `${req.protocol}://${req.get("host")}`;
  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    line_items: [{ price: price.id, quantity: 1 }],
    client_reference_id: userId,
    metadata: {
      user_id: userId,
      product_type: productType,
      product_id: productId,
      ghettochip_product_id: productId,
      ...(productType === "system"
        ? { system_id: productId }
        : { dlc_pack_id: productId }),
    },
    success_url: `${origin}/?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}/?checkout=cancelled`,
  });

  if (!session.url) {
    res.status(502).json({ error: "Stripe did not return a checkout URL." });
    return;
  }
  res.json(CreateDlcCheckoutResponse.parse({ url: session.url }));
});

router.post("/checkout/confirm", async (req, res): Promise<void> => {
  const userId = authenticatedUserId(req, res);
  if (!userId) return;

  const parsed = ConfirmDlcCheckoutBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Provide the checkout session to verify." });
    return;
  }

  const verified = await verifyAndGrantCheckoutSession(
    parsed.data.sessionId,
    userId,
  );
  if (!verified) {
    res.status(403).json({ error: "Stripe could not verify this purchase." });
    return;
  }

  const entitlements = await readEntitlements(userId);
  res.json(
    ConfirmDlcCheckoutResponse.parse({
      verified: true,
      productId: verified.productId,
      productType: verified.productType,
      entitlements,
    }),
  );
});

router.get("/health", (_req, res): void => {
  res.json({ ok: true });
});

export default router;
