import crypto from "crypto";
import { eq } from "drizzle-orm";
import { db, publishedBeatsTable, type PublishedBeat } from "@workspace/db";

export const MAX_PROJECT_BYTES = 8 * 1024 * 1024;
export const PUBLISH_LIMIT_PER_HOUR = 20;
const MAX_TITLE = 80;
const MAX_CREATOR = 40;
const MAX_CHALLENGE = 120;
const SLUG_ATTEMPTS = 5;

export class BeatInputError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
    this.name = "BeatInputError";
  }
}

export function slugify(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, "-")
    .replace(/-+/g, "-")
    .slice(0, 48)
    .replace(/^-|-$/g, "");
}

function createSlug(): string {
  return crypto.randomBytes(8).toString("hex");
}

function createManageToken(): string {
  return crypto.randomBytes(32).toString("base64url");
}

function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function tokenMatches(token: string, storedHash: string): boolean {
  const candidate = Buffer.from(hashToken(token), "utf8");
  const expected = Buffer.from(storedHash, "utf8");
  return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);
}

// Small in-memory limiter: publishing needs no identity, so the address is the
// only key available. The map keeps at most one hour of timestamps.
const publishBuckets = new Map<string, number[]>();

function withinPublishLimit(key: string): boolean {
  const now = Date.now();
  const cutoff = now - 60 * 60 * 1000;
  const recent = (publishBuckets.get(key) ?? []).filter((time) => time > cutoff);
  if (recent.length >= PUBLISH_LIMIT_PER_HOUR) {
    publishBuckets.set(key, recent);
    return false;
  }
  recent.push(now);
  publishBuckets.set(key, recent);
  if (publishBuckets.size > 5_000) {
    for (const [bucketKey, times] of publishBuckets) {
      if (!times.some((time) => time > cutoff)) publishBuckets.delete(bucketKey);
    }
  }
  return true;
}

export interface BeatSummary {
  slug: string;
  title: string;
  creator_label: string;
  challenge_prompt: string | null;
  includes_imported_audio: boolean;
  created_at: string;
}

export interface PublicBeat extends BeatSummary {
  source_kind: "published" | "starter";
  source_slug: string | null;
  source_title: string | null;
  source_creator_label: string | null;
  starter_source: string | null;
  project: Record<string, unknown>;
  ancestors: BeatSummary[];
  remixes: BeatSummary[];
}

export function toSummary(row: PublishedBeat): BeatSummary {
  return {
    slug: row.slug,
    title: row.title,
    creator_label: row.creatorLabel,
    challenge_prompt: row.challengePrompt ?? null,
    includes_imported_audio: row.includesImportedAudio,
    created_at: row.createdAt.toISOString(),
  };
}

function trimmedString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export interface PublishResult {
  row: PublishedBeat;
  manageToken: string;
}

export async function publishBeat({
  body,
  clientKey,
}: {
  body: unknown;
  clientKey: string;
}): Promise<PublishResult> {
  if (!body || typeof body !== "object") {
    throw new BeatInputError("Send a beat to publish.");
  }
  const payload = body as Record<string, unknown>;
  const title = trimmedString(payload.title);
  if (!title) {
    throw new BeatInputError("Give the beat a title.");
  }
  if (title.length > MAX_TITLE) {
    throw new BeatInputError(`Keep the title under ${MAX_TITLE} characters.`);
  }
  const creatorLabel = trimmedString(payload.creatorLabel) || "G-CHIP PRODUCER";
  if (creatorLabel.length > MAX_CREATOR) {
    throw new BeatInputError(`Keep the creator label under ${MAX_CREATOR} characters.`);
  }
  const challengePrompt = trimmedString(payload.challengePrompt);
  if (challengePrompt.length > MAX_CHALLENGE) {
    throw new BeatInputError(`Keep the challenge under ${MAX_CHALLENGE} characters.`);
  }
  const sourceKind = payload.sourceKind === "published" ? "published" : "starter";
  const project = payload.project;
  if (!project || typeof project !== "object" || Array.isArray(project)) {
    throw new BeatInputError("The beat has no project data.");
  }
  if (Buffer.byteLength(JSON.stringify(project), "utf8") > MAX_PROJECT_BYTES) {
    throw new BeatInputError("This project is too large to publish.", 413);
  }
  if (!withinPublishLimit(clientKey)) {
    throw new BeatInputError("Too many new links from this address. Try again later.", 429);
  }

  let sourceSlug: string | null = null;
  let sourceTitle: string | null = null;
  let sourceCreatorLabel: string | null = null;
  let starterSource = trimmedString((project as Record<string, unknown>).starterSource) || null;

  if (sourceKind === "published") {
    sourceSlug = trimmedString(payload.sourceSlug);
    if (!sourceSlug) throw new BeatInputError("The source beat is missing.");
    const [source] = await db
      .select()
      .from(publishedBeatsTable)
      .where(eq(publishedBeatsTable.slug, sourceSlug))
      .limit(1);
    if (!source) {
      throw new BeatInputError("The source beat is no longer public.", 404);
    }
    sourceTitle = source.title;
    sourceCreatorLabel = source.creatorLabel;
    starterSource = source.starterSource;
  }

  for (let attempt = 0; attempt < SLUG_ATTEMPTS; attempt += 1) {
    const manageToken = createManageToken();
    const [row] = await db
      .insert(publishedBeatsTable)
      .values({
        slug: createSlug(),
        manageTokenHash: hashToken(manageToken),
        title,
        creatorLabel,
        challengePrompt: challengePrompt || null,
        sourceKind,
        sourceSlug,
        sourceTitle,
        sourceCreatorLabel,
        starterSource,
        includesImportedAudio: Boolean(payload.includeImportedAudio),
        project: project as Record<string, unknown>,
      })
      .onConflictDoNothing()
      .returning();
    if (row) return { row, manageToken };
  }

  throw new BeatInputError("Could not create a share link. Try again.", 503);
}

export async function deleteBeat(slug: string, manageToken: string): Promise<void> {
  if (!manageToken) {
    throw new BeatInputError("Only the browser that published this link can remove it.", 403);
  }
  const [row] = await db
    .select()
    .from(publishedBeatsTable)
    .where(eq(publishedBeatsTable.slug, slug))
    .limit(1);
  if (!row) {
    throw new BeatInputError("That share link does not exist.", 404);
  }
  if (!tokenMatches(manageToken, row.manageTokenHash)) {
    throw new BeatInputError("Only the browser that published this link can remove it.", 403);
  }
  await db.delete(publishedBeatsTable).where(eq(publishedBeatsTable.slug, slug));
}

export async function getPublicBeat(slug: string): Promise<PublicBeat | null> {
  const [row] = await db
    .select()
    .from(publishedBeatsTable)
    .where(eq(publishedBeatsTable.slug, slug))
    .limit(1);
  if (!row) return null;

  const ancestors: BeatSummary[] = [];
  let cursor = row.sourceSlug;
  for (let depth = 0; cursor && depth < 6; depth += 1) {
    const [parent] = await db
      .select()
      .from(publishedBeatsTable)
      .where(eq(publishedBeatsTable.slug, cursor))
      .limit(1);
    if (!parent) break;
    ancestors.unshift(toSummary(parent));
    cursor = parent.sourceSlug;
  }

  const remixRows = await db
    .select()
    .from(publishedBeatsTable)
    .where(eq(publishedBeatsTable.sourceSlug, row.slug))
    .orderBy(publishedBeatsTable.createdAt)
    .limit(10);

  return {
    ...toSummary(row),
    source_kind: row.sourceKind,
    source_slug: row.sourceSlug,
    source_title: row.sourceTitle,
    source_creator_label: row.sourceCreatorLabel,
    starter_source: row.starterSource,
    project: row.project,
    ancestors,
    remixes: remixRows.map(toSummary),
  };
}
