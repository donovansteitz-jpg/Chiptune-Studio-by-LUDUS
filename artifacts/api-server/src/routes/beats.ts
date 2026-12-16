import { Router, type IRouter } from "express";
import { BeatInputError, deleteBeat, getPublicBeat, publishBeat, slugify } from "../lib/beats";

const router: IRouter = Router();

function manageTokenFrom(body: unknown, header: string | string[] | undefined): string {
  const fromHeader = Array.isArray(header) ? header[0] : header;
  if (fromHeader) return fromHeader.trim();
  if (body && typeof body === "object") {
    const value = (body as Record<string, unknown>).manageToken;
    if (typeof value === "string") return value.trim();
  }
  return "";
}

/** Public: load one shared beat, including its remix lineage. */
router.get("/beats/:slug", async (req, res): Promise<void> => {
  const slug = slugify(req.params.slug);
  if (!slug) {
    res.status(404).json({ error: "Published beat unavailable." });
    return;
  }
  const beat = await getPublicBeat(slug);
  if (!beat) {
    res.status(404).json({ error: "Published beat unavailable." });
    return;
  }
  res.json({ beat });
});

/** Public: publish a beat and receive its share link plus a manage token. */
router.post("/beats", async (req, res): Promise<void> => {
  try {
    const { row, manageToken } = await publishBeat({
      body: req.body,
      clientKey: req.ip ?? "unknown",
    });
    res.status(201).json({
      slug: row.slug,
      url: `/beat/${row.slug}`,
      manageToken,
    });
  } catch (error) {
    if (error instanceof BeatInputError) {
      res.status(error.status).json({ error: error.message });
      return;
    }
    req.log.error({ err: error }, "Failed to publish beat");
    res.status(500).json({ error: "Could not publish this beat. Please try again." });
  }
});

/** Public: remove a share link. The manage token proves who published it. */
router.delete("/beats/:slug", async (req, res): Promise<void> => {
  const token = manageTokenFrom(req.body, req.headers["x-beat-token"]);
  try {
    await deleteBeat(slugify(req.params.slug), token);
    res.json({ deleted: true });
  } catch (error) {
    if (error instanceof BeatInputError) {
      res.status(error.status).json({ error: error.message });
      return;
    }
    req.log.error({ err: error }, "Failed to delete beat");
    res.status(500).json({ error: "Could not remove this link. Please try again." });
  }
});

export default router;
