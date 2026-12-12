// Settings > Sources (spec 071 D8): the context sources an operator configured through
// IP_MCP_SOURCES_FILE, read-only. No URL and no token: the configuration is data on disk, and
// this view says only what a source is and whether it last answered.
import { z } from "zod";

/** How a source's last search ended; `never` before its first search. */
export const SOURCE_OUTCOMES = ["ok", "failed", "timed-out", "never"] as const;
export const sourceOutcomeSchema = z.enum(SOURCE_OUTCOMES);
export type SourceOutcome = z.infer<typeof sourceOutcomeSchema>;

export const sourceSettingsEntrySchema = z.object({
  name: z.string(),
  kind: z.enum(["document", "live"]),
  /** True when the source is searched only on the operator's per-question opt-in. */
  personal: z.boolean(),
  /** "as-indexed": versions lag the engine's own indexing. */
  versionBasis: z.enum(["exact", "as-indexed", "live"]),
  lastOutcome: sourceOutcomeSchema,
  /** When the last search ended; null with `never`. */
  lastAt: z.iso.datetime({ offset: true }).nullable(),
});
export type SourceSettingsEntry = z.infer<typeof sourceSettingsEntrySchema>;

/** GET /api/settings/sources. */
export const sourceSettingsListSchema = z.object({ sources: z.array(sourceSettingsEntrySchema) });
export type SourceSettingsList = z.infer<typeof sourceSettingsListSchema>;
