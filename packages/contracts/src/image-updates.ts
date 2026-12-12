// Image update inbox (spec 075): the finding an image-updates source reports, the views and API
// the Updates page reads, and the deployment file (IP_IMAGE_UPDATES_FILE). Nothing here holds a
// credential: a registry names the environment variables its credentials live in, never a value.
import { z } from "zod";

export const IMAGE_UPDATE_TYPES = ["major", "minor", "patch", "digest", "other"] as const;
export const imageUpdateTypeSchema = z.enum(IMAGE_UPDATE_TYPES);
export type ImageUpdateType = z.infer<typeof imageUpdateTypeSchema>;

export const IMAGE_ADAPTERS = ["renovate-pr", "registry", "fake"] as const;
export const imageAdapterSchema = z.enum(IMAGE_ADAPTERS);
export type ImageAdapter = z.infer<typeof imageAdapterSchema>;

export const IMAGE_MAJORS_MODES = ["include", "separate", "exclude"] as const;
export const imageMajorsSchema = z.enum(IMAGE_MAJORS_MODES);
export type ImageMajors = z.infer<typeof imageMajorsSchema>;

// ---- finding ------------------------------------------------------------------------------

/** One declared line that uses an image. */
export const imageUseSchema = z
  .object({
    host: z.string(),
    stack: z.string(),
    unit: z.string(),
    file: z.string(),
    line: z.number().int().positive().nullable(),
  })
  .strict();
export type ImageUse = z.infer<typeof imageUseSchema>;

export const imageNotesSchema = z
  .object({ text: z.string().nullable(), url: z.string().nullable() })
  .strict();
export type ImageNotes = z.infer<typeof imageNotesSchema>;

/** An existing pull request that carries the update. */
export const imageProposalSchema = z
  .object({
    kind: z.literal("pull-request"),
    repo: z.string(),
    number: z.number().int().positive(),
    url: z.string(),
    state: z.enum(["open", "merged", "closed"]),
  })
  .strict();
export type ImageProposal = z.infer<typeof imageProposalSchema>;

export const imageUpdateFindingSchema = z
  .object({
    /** `<image>@<candidate>`. */
    id: z.string().min(1),
    sourceIds: z.array(z.string()).min(1),
    /** The repository without a tag. */
    image: z.string().min(1),
    current: z.string().min(1),
    candidate: z.string().min(1),
    updateType: imageUpdateTypeSchema,
    uses: z.array(imageUseSchema),
    notes: imageNotesSchema,
    proposal: imageProposalSchema.nullable(),
    firstSeen: z.string(),
    lastSeen: z.string(),
  })
  .strict();
export type ImageUpdateFinding = z.infer<typeof imageUpdateFindingSchema>;

export const imageSummarySchema = z
  .object({ text: z.string(), model: z.string(), notesHash: z.string(), at: z.string() })
  .strict();
export type ImageSummary = z.infer<typeof imageSummarySchema>;

/** A finding as the API serves it: with its stored summary and whether its source is stale. */
export const imageUpdateViewSchema = imageUpdateFindingSchema.extend({
  summary: imageSummarySchema.nullable(),
  stale: z.boolean(),
  /** A source's `majors: separate` ranks this major in its own group with "needs care" wording. */
  needsCare: z.boolean(),
  /** The operator can open a bump pull request: no proposal yet and a source with bump settings. */
  canBump: z.boolean(),
  /** A pending `stack.deploy` plan already carries the bump: the update is evidence on its item. */
  absorbedBy: z.object({ planId: z.string(), stack: z.string() }).strict().nullable(),
});
export type ImageUpdateView = z.infer<typeof imageUpdateViewSchema>;

// ---- sources and checks --------------------------------------------------------------------

export const imageNotCheckedSchema = z.object({ image: z.string(), reason: z.string() }).strict();
export type ImageNotChecked = z.infer<typeof imageNotCheckedSchema>;

export const imageSourceStateSchema = z
  .object({
    id: z.string(),
    adapter: z.string(),
    state: z.enum(["ok", "failed"]),
    /** One word (`unreachable`, `forbidden`, `rate-limited`, `timeout`, `error`); null when ok. */
    error: z.string().nullable(),
    findings: z.number().int().nonnegative(),
    notChecked: z.array(imageNotCheckedSchema),
    notComparable: z.number().int().nonnegative(),
    /** Its findings are the last good read's, kept because this read failed. */
    stale: z.boolean(),
  })
  .strict();
export type ImageSourceState = z.infer<typeof imageSourceStateSchema>;

export const imageUpdatesResponseSchema = z
  .object({
    findings: z.array(imageUpdateViewSchema),
    sources: z.array(imageSourceStateSchema),
    lastCheck: z.object({ id: z.string(), at: z.string() }).nullable(),
  })
  .strict();
export type ImageUpdatesResponse = z.infer<typeof imageUpdatesResponseSchema>;

export const imageUpdateCheckViewSchema = z
  .object({
    id: z.string(),
    at: z.string(),
    durationMs: z.number(),
    sources: z.array(imageSourceStateSchema),
    findingIds: z.array(z.string()),
  })
  .strict();
export type ImageUpdateCheckView = z.infer<typeof imageUpdateCheckViewSchema>;

/** `GET /api/image-update-checks?limit=`. */
export const imageUpdateChecksQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(60).default(20),
});

// ---- deployment file (IP_IMAGE_UPDATES_FILE) ------------------------------------------------

const idRef = z.string().regex(/^[a-z0-9]([a-z0-9._-]{0,62}[a-z0-9])?$/, "an id");
const envName = z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/, "an environment variable name");
const repoRef = z.string().regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/, "owner/name");

const bumpSchema = z
  .object({
    repo: repoRef,
    base: z.string().min(1).default("main"),
    /** Prepended to a declared file path to get the repository path. */
    pathPrefix: z.string().default(""),
  })
  .strict();
export type ImageBumpConfig = z.infer<typeof bumpSchema>;

const common = {
  id: idRef,
  ignore: z.array(z.string().min(1)).default([]),
  ignoreStacks: z.array(z.string().min(1)).default([]),
  majors: imageMajorsSchema.default("include"),
  prerelease: z.boolean().default(false),
  bump: bumpSchema.optional(),
};

export const renovateSourceSchema = z
  .object({
    ...common,
    adapter: z.literal("renovate-pr"),
    repos: z.array(repoRef).min(1),
    query: z.string().min(1).default("is:pr is:open label:renovate"),
    bot: z.enum(["renovate", "dependabot"]).default("renovate"),
    desiredState: z.string().min(1),
  })
  .strict();

export const registrySourceSchema = z
  .object({
    ...common,
    adapter: z.literal("registry"),
    desiredState: z.string().min(1),
    registries: z
      .array(
        z
          .object({
            host: z.string().min(1),
            usernameEnv: envName.optional(),
            passwordEnv: envName.optional(),
          })
          .strict(),
      )
      .default([]),
    budget: z.number().int().min(1).max(10_000).default(60),
    releaseNotes: z
      .array(z.object({ image: z.string().min(1), url: z.string().min(1) }).strict())
      .default([]),
  })
  .strict();

export const fakeSourceSchema = z.object({ ...common, adapter: z.literal("fake") }).strict();

export const imageSourceConfigSchema = z.discriminatedUnion("adapter", [
  renovateSourceSchema,
  registrySourceSchema,
  fakeSourceSchema,
]);
export type ImageSourceConfig = z.infer<typeof imageSourceConfigSchema>;

export const imageUpdatesFileSchema = z
  .object({ sources: z.array(imageSourceConfigSchema) })
  .strict()
  .superRefine((f, ctx) => {
    const seen = new Set<string>();
    f.sources.forEach((s, i) => {
      if (seen.has(s.id)) {
        ctx.addIssue({
          code: "custom",
          path: ["sources", i, "id"],
          message: `duplicate source id ${s.id}`,
        });
      }
      seen.add(s.id);
    });
  });
export type ImageUpdatesFile = z.infer<typeof imageUpdatesFileSchema>;

/** The Timeline event kind a bump pull request raises. */
export const IMAGE_BUMP_OPENED_KIND = "image.bump-opened";
