import { createInsertSchema } from "drizzle-zod";
import { pgTable, primaryKey, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { z } from "zod/v4";

export const dlcEntitlementsTable = pgTable(
  "dlc_entitlements",
  {
    userId: text("user_id").notNull(),
    productId: text("product_id").notNull(),
    productType: text("product_type").$type<"system" | "sound_pack">().notNull(),
    stripeCheckoutSessionId: text("stripe_checkout_session_id"),
    stripePaymentIntentId: text("stripe_payment_intent_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.productId] }),
    uniqueIndex("dlc_entitlements_checkout_session_idx").on(
      table.stripeCheckoutSessionId,
    ),
  ],
);

export const insertDlcEntitlementSchema = createInsertSchema(
  dlcEntitlementsTable,
).omit({ createdAt: true });

export type InsertDlcEntitlement = z.infer<typeof insertDlcEntitlementSchema>;
export type DlcEntitlement = typeof dlcEntitlementsTable.$inferSelect;
