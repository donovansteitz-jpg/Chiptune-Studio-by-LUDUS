import { and, eq } from "drizzle-orm";
import { db } from "@workspace/db";
import * as dbWorkspace from "@workspace/db";
const dlcEntitlementsTable = (dbWorkspace as Record<string, unknown>).dlcEntitlementsTable ?? Object.values(dbWorkspace).find((v) => v && typeof v === "object" && Symbol.for("drizzle:Name") in (v as Record<symbol, unknown>));
import { GetDlcEntitlementsResponse } from "@workspace/api-zod";
import { freeSoundPackIds } from "./dlc-catalog";

export async function restoreDlcEntitlements(userId: string) {
  await Promise.all(
    freeSoundPackIds.map((productId) =>
      db
        .insert(dlcEntitlementsTable)
        .values({ userId, productId, productType: "sound_pack" })
        .onConflictDoNothing(),
    ),
  );

  const rows = await db
    .select({
      productId: dlcEntitlementsTable.productId,
      productType: dlcEntitlementsTable.productType,
    })
    .from(dlcEntitlementsTable)
    .where(eq(dlcEntitlementsTable.userId, userId));

  return GetDlcEntitlementsResponse.parse({
    userId,
    systemIds: rows
      .filter((row) => row.productType === "system")
      .map((row) => row.productId)
      .sort(),
    packIds: rows
      .filter((row) => row.productType === "sound_pack")
      .map((row) => row.productId)
      .sort(),
  });
}

export async function userOwnsProduct(
  userId: string,
  productId: string,
  productType: "system" | "sound_pack",
): Promise<boolean> {
  const [row] = await db
    .select({ productId: dlcEntitlementsTable.productId })
    .from(dlcEntitlementsTable)
    .where(
      and(
        eq(dlcEntitlementsTable.userId, userId),
        eq(dlcEntitlementsTable.productId, productId),
        eq(dlcEntitlementsTable.productType, productType),
      ),
    )
    .limit(1);

  return Boolean(row);
}

export async function grantDlcEntitlement({
  userId,
  productId,
  productType,
  sessionId,
  paymentIntentId,
}: {
  userId: string;
  productId: string;
  productType: "system" | "sound_pack";
  sessionId: string;
  paymentIntentId: string | null;
}): Promise<void> {
  await db
    .insert(dlcEntitlementsTable)
    .values({
      userId,
      productId,
      productType,
      stripeCheckoutSessionId: sessionId,
      stripePaymentIntentId: paymentIntentId,
    })
    .onConflictDoNothing();
}
