// The sandbox on the wire (spec 181, ADR-0136): the limits a sandbox is opened with, the record the
// app keeps of each one, the `sandbox-check` evidence a plan carries, and what Settings reads.
// Nothing here ever holds a credential: a sandbox has none, and exec output is only kept as a capped
// excerpt after the guard screened it.
import { z } from "zod";
import { actorSchema } from "./actor.js";
import { guardVerdictSchema } from "./guard.js";

/** What a sandbox may reach: nothing, or an allow-list of hosts (only where the adapter can). */
export const sandboxNetworkSchema = z.union([
  z.literal("none"),
  z.object({ allow: z.array(z.string().min(1).max(200)).min(1).max(50) }),
]);
export type SandboxNetwork = z.infer<typeof sandboxNetworkSchema>;

/** The limits one sandbox is opened with. */
export const sandboxLimitsSchema = z.object({
  cpu: z.number().int().min(1).max(64),
  memoryMb: z.number().int().min(16).max(1_048_576),
  diskMb: z.number().int().min(16).max(10_485_760),
  /** Closed by the reaper after this many seconds without an exec. */
  idleSec: z.number().int().min(10).max(86_400),
});
export type SandboxLimits = z.infer<typeof sandboxLimitsSchema>;

/** The longest excerpt of exec output the app keeps (4 KiB). */
export const SANDBOX_EXCERPT_MAX = 4096;

export const SANDBOX_CLOSE_REASONS = ["closed", "idle", "leftover"] as const;
export const sandboxCloseReasonSchema = z.enum(SANDBOX_CLOSE_REASONS);
export type SandboxCloseReason = z.infer<typeof sandboxCloseReasonSchema>;

/** A sandbox as Settings lists it. */
export const sandboxViewSchema = z.object({
  id: z.string(),
  /** The adapter that holds it: `fake`, `proxmox-lxc`, `container`, `firecracker`. */
  adapter: z.string(),
  image: z.string(),
  purpose: z.string(),
  opener: actorSchema,
  limits: sandboxLimitsSchema,
  network: sandboxNetworkSchema,
  openedAt: z.string(),
  lastUsedAt: z.string(),
  /** Null while it is open. */
  closedAt: z.string().nullable(),
  closeReason: sandboxCloseReasonSchema.nullable(),
  /** Set when the adapter could not close it: the reaper retries and an Inbox item names it. */
  closeError: z.string().nullable(),
});
export type SandboxView = z.infer<typeof sandboxViewSchema>;

/** GET /api/sandboxes. */
export const sandboxesResponseSchema = z.object({
  /** False when IP_SANDBOX is unset: nothing runs and nothing is offered. */
  configured: z.boolean(),
  adapter: z.string().nullable(),
  defaults: sandboxLimitsSchema.nullable(),
  maxOpen: z.number().int().nullable(),
  execTimeoutSec: z.number().int().nullable(),
  openCount: z.number().int(),
  /** When the reaper last ran; null before the first run. */
  lastReapAt: z.string().nullable(),
  /** Whether a recipes file is set (IP_SANDBOX_CHECKS_FILE) and how many recipes it holds. */
  recipes: z.number().int(),
  /** One line from the adapter, for example its runtime and the last verify result (spec 186). */
  detail: z.string().nullable().optional(),
  sandboxes: z.array(sandboxViewSchema),
});
export type SandboxesResponse = z.infer<typeof sandboxesResponseSchema>;

/** The plan families a check recipe can apply to. */
export const SANDBOX_CHECK_FAMILIES = ["stack", "iac", "proxy"] as const;
export const sandboxCheckFamilySchema = z.enum(SANDBOX_CHECK_FAMILIES);
export type SandboxCheckFamily = z.infer<typeof sandboxCheckFamilySchema>;

/**
 * The evidence a plan carries from a check run in a sandbox (spec 181 D8). `guard` is the guard's
 * verdict on the output when it was not a plain pass.
 */
export const sandboxCheckEvidenceSchema = z.object({
  kind: z.literal("sandbox-check"),
  recipe: z.string(),
  passed: z.boolean(),
  /** The exit code of the step that decided the result; null when it did not exit (timeout). */
  exitCode: z.number().int().nullable(),
  /** At most 4 KiB, redacted and guard-screened; the guard's reasons replace it on a block. */
  excerpt: z.string().max(SANDBOX_EXCERPT_MAX),
  sandboxKind: z.string(),
  ranAt: z.string(),
  guard: guardVerdictSchema.optional(),
});
export type SandboxCheckEvidence = z.infer<typeof sandboxCheckEvidenceSchema>;

/** One check recipe of IP_SANDBOX_CHECKS_FILE (spec 181 D7). */
export const sandboxRecipeSchema = z.object({
  id: z.string().regex(/^[a-z][a-z0-9-]{0,62}$/),
  applies: z.object({
    family: sandboxCheckFamilySchema,
    /** For a stack: only stacks served by this runner kind. Unused by other families. */
    runner: z.string().min(1).max(100).optional(),
  }),
  image: z.string().min(1).max(200),
  /** Which files go in: the ones the source declares, or the ones the app rendered. */
  files: z.enum(["declared", "rendered"]),
  /** Where the files are put and the commands run, an absolute path. */
  workdir: z.string().regex(/^\/[^\0]*$/),
  /** One command, as a list. A recipe with several commands lists several steps. */
  argv: z.array(z.string().min(1)).min(1),
  /** More commands to run after `argv`, each a list; the first non-passing one decides. */
  // biome-ignore lint/suspicious/noThenProperty: a recipe key in the YAML file, never awaited (spec 181 D7)
  then: z
    .array(z.array(z.string().min(1)).min(1))
    .max(10)
    .optional(),
  passExitCodes: z.array(z.number().int()).min(1).optional(),
  timeoutSec: z.number().int().min(1).max(600).optional(),
});
export type SandboxRecipe = z.infer<typeof sandboxRecipeSchema>;

/** The checks file: a list of recipes. */
export const sandboxRecipesFileSchema = z.object({
  recipes: z.array(sandboxRecipeSchema).max(100),
});
export type SandboxRecipesFile = z.infer<typeof sandboxRecipesFileSchema>;
