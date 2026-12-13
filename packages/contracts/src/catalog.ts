// Service catalog on the wire (spec 046, ADR-0028): per-service facts the operator keeps in a
// catalog (Akashic, a file, later an IaC repository). Runtime-neutral: nothing here names a store.
import { z } from "zod";
import { subjectKeySchema } from "./backups.js";
import { householdBlockSchema } from "./household-status.js";

export const CATALOG_NAME_PATTERN = /^[a-z0-9][a-z0-9-]{0,62}$/;
export const CATALOG_PURPOSE_MAX = 500;
export const CATALOG_NOTES_MAX = 2000;
export const CATALOG_DOCS_MAX = 20;
export const CATALOG_DEPENDS_ON_MAX = 20;
export const CATALOG_DEPENDS_ON_LABEL_MAX = 40;

export const catalogNameSchema = z.string().regex(CATALOG_NAME_PATTERN);

export const placementSchema = z
  .union([
    z.strictObject({ stack: z.string().regex(/^[^/\s]+\/[^/\s]+$/) }),
    z.strictObject({ host: z.string().min(1) }),
    z.strictObject({ vmid: z.number().int().positive() }),
  ])
  .nullable();
export type Placement = z.infer<typeof placementSchema>;

export const catalogDocSchema = z.strictObject({
  title: z.string().min(1),
  /** A URL or `akashic:<id>`. */
  ref: z.string().min(1),
});
export type CatalogDoc = z.infer<typeof catalogDocSchema>;

export const backupExpectationSchema = z
  .union([
    z.strictObject({ expected: z.literal("subject"), subject: subjectKeySchema }),
    z.strictObject({ expected: z.literal("none"), reason: z.string().min(1) }),
  ])
  .nullable();
export type BackupExpectation = z.infer<typeof backupExpectationSchema>;

export const dependsOnSchema = z.strictObject({
  /** The service this one needs; may name a service not (yet) in the catalog. */
  service: z.string().regex(CATALOG_NAME_PATTERN),
  /** What the link is: "reads", "routes to", "calls". */
  label: z.string().min(1).max(CATALOG_DEPENDS_ON_LABEL_MAX),
});
export type DependsOn = z.infer<typeof dependsOnSchema>;

/** The fields an operator edits. */
export const catalogFieldsSchema = z.object({
  displayName: z.string().min(1).nullable(),
  purpose: z.string().max(CATALOG_PURPOSE_MAX),
  placement: placementSchema,
  docs: z.array(catalogDocSchema).max(CATALOG_DOCS_MAX),
  backup: backupExpectationSchema,
  notes: z.string().max(CATALOG_NOTES_MAX),
  /** Declared service links (spec 055); entries from before it read as empty. */
  dependsOn: z.array(dependsOnSchema).max(CATALOG_DEPENDS_ON_MAX).default([]),
  /** Whether and how the service shows on the household status page (spec 133); absent: not shown. */
  household: householdBlockSchema.nullable().optional(),
});
export type CatalogFields = z.infer<typeof catalogFieldsSchema>;

export const catalogEntrySchema = catalogFieldsSchema.extend({
  name: catalogNameSchema,
  version: z.number().int().min(1),
  updatedAt: z.string(),
  updatedBy: z.string().nullable(),
  /** The adapter's own id for the entry (an Akashic entry id); read-only. */
  sourceId: z.string().nullable(),
});
export type CatalogEntryView = z.infer<typeof catalogEntrySchema>;

export const unreadableEntrySchema = z.object({ sourceId: z.string(), reason: z.string() });
export type UnreadableEntry = z.infer<typeof unreadableEntrySchema>;

export const catalogListSchema = z.object({
  entries: z.array(catalogEntrySchema),
  unreadable: z.array(unreadableEntrySchema),
  /** The last good read (ISO time); null when never read. Optional so a bare list still parses. */
  readAt: z.string().nullable().optional(),
  /** Why a newer read failed; the list is then the last good one. */
  unreachable: z.string().nullable().optional(),
});
export type CatalogList = z.infer<typeof catalogListSchema>;

/** `PUT /api/services/:name`: the editable fields plus the version the editor saw (null = create). */
export const catalogPutRequestSchema = catalogFieldsSchema.extend({
  expectedVersion: z.number().int().min(1).nullable(),
});
export type CatalogPutRequest = z.infer<typeof catalogPutRequestSchema>;
