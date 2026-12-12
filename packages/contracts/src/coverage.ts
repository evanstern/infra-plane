// Coverage matrix on the wire (spec 046, research R3): one row per catalogued service, one cell
// per built column. A column whose source is not configured is absent from `columns`.
import { z } from "zod";

export const COVERAGE_COLUMNS = [
  "needs-you",
  "monitored",
  "backed-up",
  "restore-tested",
  "expiry",
  "documented",
  "image-pinned",
  "log-capped",
] as const;
export const COVERAGE_STATES = ["covered", "gap", "not-applicable"] as const;
/**
 * Which family's pill a cell uses: Coverage, Check, Backup flag, Verification, Restore proof, Expiry; or
 * `count`, a number shown as text (the Needs you column; `state` is the count).
 */
export const COVERAGE_FAMILIES = [
  "coverage",
  "count",
  "check",
  "backup-flag",
  "verification",
  "restore-proof",
  "expiry",
] as const;

export const coverageColumnSchema = z.enum(COVERAGE_COLUMNS);
export const coverageStateSchema = z.enum(COVERAGE_STATES);
export const coverageFamilySchema = z.enum(COVERAGE_FAMILIES);
export type CoverageColumn = z.infer<typeof coverageColumnSchema>;
export type CoverageState = z.infer<typeof coverageStateSchema>;
export type CoverageFamily = z.infer<typeof coverageFamilySchema>;

export const coverageCellSchema = z.object({
  column: coverageColumnSchema,
  family: coverageFamilySchema,
  /** `covered`, `gap` or `not-applicable` for the Coverage family; the family's own state otherwise. */
  state: z.string(),
  label: z.string(),
  href: z.string(),
  reason: z.string().nullable(),
});
export type CoverageCell = z.infer<typeof coverageCellSchema>;

export const coverageRowSchema = z.object({
  service: z.string(),
  displayName: z.string().nullable(),
  entity: z.string().regex(/^service:.+$/),
  cells: z.array(coverageCellSchema),
  gaps: z.number().int().min(0),
});
export type CoverageRow = z.infer<typeof coverageRowSchema>;

export const coverageSchema = z.object({
  columns: z.array(coverageColumnSchema),
  rows: z.array(coverageRowSchema),
  sources: z.array(
    z.object({ name: z.string(), reachable: z.boolean(), readAt: z.string().nullable() }),
  ),
});
export type Coverage = z.infer<typeof coverageSchema>;
