import type Stripe from "stripe";
import {
  getCatalogProduct,
  isPurchasable,
  type ProductType,
} from "./dlc-catalog";
import { grantDlcEntitlement } from "./dlc-entitlements";
import { getUncachableStripeClient } from "./stripeClient";

function productTypeFromMetadata(
  metadata: Stripe.Metadata | null,
): ProductType | null {
  const type = metadata?.product_type;
  if (type === "system" || type === "sound_pack") return type;
  return metadata?.dlc_pack_id ? "sound_pack" : null;
}

function productIdFromMetadata(metadata: Stripe.Metadata | null): string | null {
  return (
    metadata?.product_id ||
    metadata?.ghettochip_product_id ||
    metadata?.system_id ||
    metadata?.dlc_pack_id ||
    null
  );
}

export async function verifyAndGrantCheckoutSession(
  sessionId: string,
  expectedUserId: string,
): Promise<{ productId: string; productType: ProductType } | null> {
  if (!sessionId.startsWith("cs_")) return null;

  const stripe = await getUncachableStripeClient();
  const session = await stripe.checkout.sessions.retrieve(sessionId);
  const metadata = session.metadata;
  const productType = productTypeFromMetadata(metadata);
  const productId = productIdFromMetadata(metadata);
  if (!productType || !productId) return null;

  const product = getCatalogProduct(productType, productId);
  if (!product || !isPurchasable(product)) return null;

  if (
    session.mode !== "payment" ||
    session.payment_status !== "paid" ||
    session.client_reference_id !== expectedUserId ||
    metadata?.user_id !== expectedUserId ||
    session.currency !== "usd"
  ) {
    return null;
  }

  const lineItems = await stripe.checkout.sessions.listLineItems(session.id, {
    limit: 2,
  });
  if (lineItems.data.length !== 1 || lineItems.data[0].quantity !== 1) return null;

  const lineItem = lineItems.data[0];
  const price =
    typeof lineItem.price === "string"
      ? await stripe.prices.retrieve(lineItem.price)
      : lineItem.price;
  if (!price || price.currency !== "usd" || price.unit_amount === null) return null;

  const actualProduct =
    typeof price.product === "string"
      ? await stripe.products.retrieve(price.product)
      : price.product;
  const stripeProductId =
    price.metadata.ghettochip_product_id ||
    price.metadata.product_id ||
    price.metadata.system_id ||
    price.metadata.dlc_pack_id ||
    actualProduct.metadata.ghettochip_product_id ||
    actualProduct.metadata.product_id ||
    actualProduct.metadata.system_id ||
    actualProduct.metadata.dlc_pack_id;

  if (stripeProductId !== productId) return null;

  const currentPrice = product.priceCents;
  const acceptedPrices =
    productType === "sound_pack" &&
    productId.startsWith("dlc_") &&
    currentPrice !== null
      ? [currentPrice, 499]
      : [currentPrice];
  if (!acceptedPrices.includes(price.unit_amount)) return null;
  if (session.amount_total !== price.unit_amount) return null;

  await grantDlcEntitlement({
    userId: expectedUserId,
    productId,
    productType,
    sessionId: session.id,
    paymentIntentId:
      typeof session.payment_intent === "string"
        ? session.payment_intent
        : session.payment_intent?.id || null,
  });

  return { productId, productType };
}
