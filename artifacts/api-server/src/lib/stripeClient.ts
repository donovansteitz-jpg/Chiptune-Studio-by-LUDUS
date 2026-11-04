import Stripe from "stripe";
import { StripeSync } from "stripe-replit-sync";

interface StripeConnectorSettings {
  secret?: string;
  secret_key?: string;
  secretKey?: string;
  api_key?: string;
  apiKey?: string;
  publishable?: string;
  publishable_key?: string;
  publishableKey?: string;
  webhook_secret?: string;
  webhookSecret?: string;
}

interface StripeConnectionResponse {
  items?: Array<{ settings?: StripeConnectorSettings }>;
}

export async function getStripeCredentials(): Promise<{
  secretKey: string;
  publishableKey: string;
  webhookSecret: string;
  isTestMode: boolean;
}> {
  const hostname = process.env.REPLIT_CONNECTORS_HOSTNAME;
  const replitToken = process.env.REPL_IDENTITY
    ? `repl ${process.env.REPL_IDENTITY}`
    : process.env.WEB_REPL_RENEWAL
      ? `depl ${process.env.WEB_REPL_RENEWAL}`
      : null;

  if (!hostname || !replitToken) {
    throw new Error("Stripe integration environment is unavailable. Connect Stripe in Integrations.");
  }

  const response = await fetch(
    `https://${hostname}/api/v2/connection?include_secrets=true&connector_names=stripe`,
    {
      headers: { Accept: "application/json", X_REPLIT_TOKEN: replitToken },
      signal: AbortSignal.timeout(10_000),
    },
  );

  if (!response.ok) {
    throw new Error(`Stripe credential lookup failed with status ${response.status}.`);
  }

  const data = (await response.json()) as StripeConnectionResponse;
  const settings = data.items?.[0]?.settings;
  const secretKey =
    settings?.secret ||
    settings?.secret_key ||
    settings?.secretKey ||
    settings?.api_key ||
    settings?.apiKey;

  if (!secretKey) {
    throw new Error("Stripe integration is connected but has no usable secret key.");
  }

  return {
    secretKey,
    publishableKey:
      settings?.publishable ||
      settings?.publishable_key ||
      settings?.publishableKey ||
      "",
    webhookSecret: settings?.webhook_secret || settings?.webhookSecret || "",
    isTestMode: secretKey.startsWith("sk_test_"),
  };
}

export async function getUncachableStripeClient(): Promise<Stripe> {
  const { secretKey } = await getStripeCredentials();
  return new Stripe(secretKey, { maxNetworkRetries: 2 });
}

export async function getStripeSync(): Promise<StripeSync> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("DATABASE_URL is required for Stripe webhook processing.");

  const { secretKey, webhookSecret } = await getStripeCredentials();
  return new StripeSync({
    poolConfig: { connectionString: databaseUrl },
    stripeSecretKey: secretKey,
    stripeWebhookSecret: webhookSecret,
  });
}
