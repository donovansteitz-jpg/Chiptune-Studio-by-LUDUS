import { sql } from "drizzle-orm";
import { Router, type IRouter } from "express";
import { GetDlcCatalogResponse } from "@workspace/api-zod";
import { db } from "@workspace/db";
import { retroSystems, soundPacks } from "../lib/dlc-catalog";

const router: IRouter = Router();

router.get("/dlc/catalog", (_req, res): void => {
  const response = GetDlcCatalogResponse.parse({
    systems: retroSystems,
    packs: soundPacks,
  });
  res.json(response);
});

router.get("/health", async (req, res): Promise<void> => {
  try {
    await db.execute(sql`select 1`);
    res.json({ ok: true });
  } catch (error) {
    req.log.warn({ err: error }, "Health check could not reach the database");
    res.status(503).json({ ok: false });
  }
});

export default router;
