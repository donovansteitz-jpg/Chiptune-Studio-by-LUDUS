import app from "./app";
import { logger } from "./lib/logger";
import { getStripeCredentials, getStripeSync } from "./lib/stripeClient";
import { runMigrations } from "stripe-replit-sync";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

async function initializeStripe(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("DATABASE_URL is required for Stripe integration.");

  await runMigrations({ databaseUrl, schema: "stripe" });
  const credentials = await getStripeCredentials();

  // Keep development setup isolated from live Stripe data.
  if (!credentials.isTestMode) {
    logger.warn("Stripe is connected in live mode; development skips test webhook setup.");
    return;
  }

  const domains = process.env.REPLIT_DOMAINS?.split(",").map((domain) => domain.trim()).filter(Boolean);
  if (domains?.[0]) {
    const stripeSync = await getStripeSync();
    await stripeSync.findOrCreateManagedWebhook(
      `https://${domains[0]}/api/stripe/webhook`,
    );
    logger.info("Stripe test webhook is ready");
  }
}

await initializeStripe();

app.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");
});
