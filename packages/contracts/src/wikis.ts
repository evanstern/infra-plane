// Configured wikis on the wire (spec 121): wikis of the spec 096 format (a folder of Markdown
// notes with front matter, `[[wikilinks]]` and an INDEX) beyond the bundled `app-docs`. They are
// listed in a file (IP_WIKIS_FILE) and edited in the app, layered the way host access is (spec 064):
// an app record overrides the file entry with the same name, and can disable it. Nothing here holds
// a secret; a wiki is a folder path inside the container and a version rule.
import { z } from "zod";

/** The bundled wiki's name; a configured wiki cannot take it. */
export const BUNDLED_WIKI_NAME = "app-docs";

/** The docs page a configuration error points to. */
export const WIKIS_DOCS_PAGE = "docs/wikis.md";

/** Lower-case words joined by single hyphens, for example `lab-wiki`. */
export const WIKI_NAME_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export const wikiNameSchema = z
  .string()
  .min(1, "must not be empty")
  .max(64)
  .regex(WIKI_NAME_PATTERN, "must be kebab-case, for example lab-wiki")
  .refine(
    (n) => n !== BUNDLED_WIKI_NAME,
    `${BUNDLED_WIKI_NAME} is the bundled wiki; choose another name`,
  );

/**
 * How a wiki is read. Only "folder" exists today. To add a kind (a git checkout, for example):
 * append it here, add its builder to the wiring in apps/server/src/qa-wiring.ts, and document it
 * in docs/wikis.md. The record and wire schemas need no other change.
 */
export const WIKI_ADAPTERS = ["folder"] as const;
export const wikiAdapterSchema = z.enum(WIKI_ADAPTERS, {
  error: `must be one of: ${WIKI_ADAPTERS.join(", ")}`,
});
export type WikiAdapter = z.infer<typeof wikiAdapterSchema>;

/**
 * How the version every citation carries is set: a fixed text, or `mtime`, the modification time
 * of the newest note (an ISO timestamp), so the version moves when a note does.
 */
export const wikiVersionConfigSchema = z.discriminatedUnion(
  "basis",
  [
    z.object({ basis: z.literal("fixed"), value: z.string().trim().min(1).max(64) }).strict(),
    z.object({ basis: z.literal("mtime") }).strict(),
  ],
  { error: 'must be { basis: "fixed", value: "<text>" } or { basis: "mtime" }' },
);
export type WikiVersionConfig = z.infer<typeof wikiVersionConfigSchema>;

/** The folder's path inside the container: absolute, one line. */
export const wikiPathSchema = z
  .string()
  .min(1, "must not be empty")
  .max(1024)
  .regex(/^\/[^\n\r\0]*$/, "must be an absolute path inside the container");

export const wikiLabelSchema = z.string().trim().min(1, "must not be empty").max(80);

/** One wiki as the file lists it. */
export const wikiConfigEntrySchema = z
  .object({
    name: wikiNameSchema,
    label: wikiLabelSchema,
    adapter: wikiAdapterSchema,
    path: wikiPathSchema,
    version: wikiVersionConfigSchema,
    enabled: z.boolean().default(true),
  })
  .strict();
export type WikiConfigEntry = z.infer<typeof wikiConfigEntrySchema>;

/** The fields an app record may set; for a file wiki the app overrides only the ones it names. */
export const wikiFieldsSchema = z
  .object({
    label: wikiLabelSchema.optional(),
    adapter: wikiAdapterSchema.optional(),
    path: wikiPathSchema.optional(),
    version: wikiVersionConfigSchema.optional(),
    enabled: z.boolean().optional(),
  })
  .strict();
export type WikiFields = z.infer<typeof wikiFieldsSchema>;

/** `PUT /api/wikis/:name`: the fields, and the version the editor saw (null = create). */
export const wikiPutRequestSchema = wikiFieldsSchema.extend({
  expectedVersion: z.number().int().min(1).nullable(),
});
export type WikiPutRequest = z.infer<typeof wikiPutRequestSchema>;

/** The body of a remove: an optional version to check. */
export const wikiVersionRequestSchema = z
  .object({ expectedVersion: z.number().int().min(1).nullable().optional() })
  .strict();
export type WikiVersionRequest = z.infer<typeof wikiVersionRequestSchema>;

export const WIKI_ORIGINS = ["bundled", "file", "app"] as const;
export const wikiOriginSchema = z.enum(WIKI_ORIGINS);
export type WikiOrigin = z.infer<typeof wikiOriginSchema>;

export const wikiProblemViewSchema = z
  .object({
    /** The note the problem is in; null for the wiki as a whole (the folder, the INDEX). */
    note: z.string().nullable(),
    message: z.string(),
  })
  .strict();
export type WikiProblemView = z.infer<typeof wikiProblemViewSchema>;

/** `ok`, `problems` (served, with notes reported), `unreadable` (not served) or `disabled`. */
export const WIKI_STATUSES = ["ok", "problems", "unreadable", "disabled"] as const;
export const wikiStatusSchema = z.enum(WIKI_STATUSES);
export type WikiStatus = z.infer<typeof wikiStatusSchema>;

export const wikiViewSchema = z
  .object({
    name: z.string(),
    label: z.string(),
    origin: wikiOriginSchema,
    adapter: wikiAdapterSchema.nullable(),
    /** The folder inside the container; null for the bundled wiki. */
    path: z.string().nullable(),
    /** How the version is set; null for the bundled wiki (the app's release version). */
    versionConfig: wikiVersionConfigSchema.nullable(),
    /** The version citations carry; null when the wiki is not read. */
    version: z.string().nullable(),
    enabled: z.boolean(),
    /** Notes the INDEX lists; 0 when the wiki is not read. */
    notes: z.number().int().min(0),
    problems: z.array(wikiProblemViewSchema),
    status: wikiStatusSchema,
    /** The app record's version; null when the app holds no record for the wiki. */
    recordVersion: z.number().int().min(1).nullable(),
    /** The fields the app record sets: what "remove" would drop. Empty when there is no record. */
    overrides: wikiFieldsSchema,
  })
  .strict();
export type WikiView = z.infer<typeof wikiViewSchema>;

export const wikiListSchema = z.object({ wikis: z.array(wikiViewSchema) }).strict();
export type WikiList = z.infer<typeof wikiListSchema>;

/** `DELETE /api/wikis/:name`: what the remove dropped, and the wiki as it is now. */
export const wikiRemoveResultSchema = z
  .object({
    name: z.string(),
    removed: wikiFieldsSchema,
    /** Null when the wiki is gone (an app-only wiki); the file's values otherwise. */
    wiki: wikiViewSchema.nullable(),
  })
  .strict();
export type WikiRemoveResult = z.infer<typeof wikiRemoveResultSchema>;
