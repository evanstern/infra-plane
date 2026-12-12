// Dependency map and blast radius on the wire (spec 055). Runtime-neutral: nothing here names a
// runtime, a hypervisor or a catalog store. The graph is read on demand and never stored; the
// blast radius is computed when a plan is made and stored on the plan (ADR-0009).
import { z } from "zod";
import { ENTITY_KEY_RE } from "./timeline.js";

/** Entity keys the graph knows: the timeline keys plus `host:<runtime host>`. */
export const DEPENDENCY_ENTITY_KEY_RE = new RegExp(`${ENTITY_KEY_RE.source}|^host:.+$`);
export const dependencyEntityKeySchema = z.string().regex(DEPENDENCY_ENTITY_KEY_RE);
export type DependencyEntityKey = z.infer<typeof dependencyEntityKeySchema>;

export const DEPENDENCY_RELATIONS = [
  "runs-on",
  "mounts-volume",
  "joins-network",
  "placed-on",
  "depends-on",
] as const;
export const dependencyRelationSchema = z.enum(DEPENDENCY_RELATIONS);
export type DependencyRelation = z.infer<typeof dependencyRelationSchema>;

export const DEPENDENCY_ORIGINS = ["discovered", "declared"] as const;
export const dependencyOriginSchema = z.enum(DEPENDENCY_ORIGINS);
export type DependencyOrigin = z.infer<typeof dependencyOriginSchema>;

export const DEPENDENCY_SOURCES = ["hypervisor", "runtime", "catalog"] as const;
export const dependencySourceNameSchema = z.enum(DEPENDENCY_SOURCES);
export type DependencySourceName = z.infer<typeof dependencySourceNameSchema>;

/** `from` needs `to`. `via` is the shared volume or network name, or the declared label. */
export const dependencyEdgeSchema = z.object({
  from: dependencyEntityKeySchema,
  to: dependencyEntityKeySchema,
  relation: dependencyRelationSchema,
  origin: dependencyOriginSchema,
  via: z.string().nullable(),
});
export type DependencyEdge = z.infer<typeof dependencyEdgeSchema>;

export const dependencyEntitySchema = z.object({
  key: dependencyEntityKeySchema,
  kind: z.string(),
  name: z.string(),
});
export type DependencyEntity = z.infer<typeof dependencyEntitySchema>;

export const missingSourceSchema = z.object({
  source: dependencySourceNameSchema,
  reason: z.string(),
});
export type MissingSource = z.infer<typeof missingSourceSchema>;

export const dependencyGraphSchema = z.object({
  entities: z.array(dependencyEntitySchema),
  edges: z.array(dependencyEdgeSchema),
  missing: z.array(missingSourceSchema),
  readAt: z.string(),
});
export type DependencyGraphView = z.infer<typeof dependencyGraphSchema>;

export const BLAST_EFFECTS = ["unavailable", "stopped", "none"] as const;
export const blastEffectSchema = z.enum(BLAST_EFFECTS);
export type BlastEffect = z.infer<typeof blastEffectSchema>;

/** At most this many entities are listed; the rest are counted by `truncated`. */
export const BLAST_RADIUS_MAX = 200;

export const blastRadiusEntrySchema = z.object({
  key: dependencyEntityKeySchema,
  kind: z.string(),
  name: z.string(),
  relation: dependencyRelationSchema,
  via: z.string().nullable(),
  hop: z.number().int().min(1),
  sentence: z.string(),
});
export type BlastRadiusEntry = z.infer<typeof blastRadiusEntrySchema>;

export const blastRadiusSchema = z.object({
  target: dependencyEntityKeySchema,
  effect: blastEffectSchema,
  entries: z.array(blastRadiusEntrySchema),
  /** Entities in the graph the action does not touch. */
  untouched: z.number().int().min(0),
  truncated: z.boolean(),
  complete: z.boolean(),
  missing: z.array(missingSourceSchema),
  computedAt: z.string(),
});
export type BlastRadiusView = z.infer<typeof blastRadiusSchema>;

/** `GET /api/dependencies?entity=<key>`. */
export const dependenciesQuerySchema = z.object({ entity: z.string().min(1) });
export const dependenciesResponseSchema = z.object({
  entity: dependencyEntityKeySchema,
  needs: z.array(dependencyEdgeSchema),
  neededBy: z.array(dependencyEdgeSchema),
  missing: z.array(missingSourceSchema),
});
export type DependenciesResponse = z.infer<typeof dependenciesResponseSchema>;

/**
 * `GET /api/blast-radius?entity=<key>&action=<plan action>`; the action is optional. Kept a plain
 * string here because `plans.ts` imports this file (the plan carries a blast radius); the route
 * checks it against the plan actions.
 */
export const blastRadiusQuerySchema = z.object({
  entity: z.string().min(1),
  action: z.string().min(1).optional(),
});
export type BlastRadiusQuery = z.infer<typeof blastRadiusQuerySchema>;
