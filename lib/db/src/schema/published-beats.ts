import { boolean, index, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";

/**
 * Public share links created by the studio. The whole project payload lives in
 * `project` as JSON so the studio can restore a session without a fixed schema.
 * Remix lineage is a self-reference through `sourceSlug`.
 *
 * There are no accounts. A published beat returns a one-time manage token that
 * the browser keeps, so only the publisher can remove the link. Only the hash of
 * that token is stored.
 */
export const publishedBeatsTable = pgTable(
  "published_beats",
  {
    slug: text("slug").primaryKey(),
    manageTokenHash: text("manage_token_hash").notNull(),
    title: text("title").notNull(),
    creatorLabel: text("creator_label").notNull(),
    challengePrompt: text("challenge_prompt"),
    sourceKind: text("source_kind").$type<"published" | "starter">().notNull(),
    sourceSlug: text("source_slug"),
    sourceTitle: text("source_title"),
    sourceCreatorLabel: text("source_creator_label"),
    starterSource: text("starter_source"),
    includesImportedAudio: boolean("includes_imported_audio").notNull().default(false),
    project: jsonb("project").$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("published_beats_source_idx").on(table.sourceSlug)],
);

export type PublishedBeat = typeof publishedBeatsTable.$inferSelect;
