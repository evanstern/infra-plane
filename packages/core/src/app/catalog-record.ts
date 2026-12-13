// The record form of a catalog entry (spec 046): what adapters store and parse. One codec for every
// adapter, so the file and Akashic entries mean the same thing. Validation reuses the wire schemas.
import {
  type CatalogEntryView,
  catalogEntrySchema,
  catalogFieldsSchema,
  catalogNameSchema,
} from "@infra-plane/contracts";
import { PortError } from "../ports/errors.js";
import type { CatalogEntry, CatalogEntryInput } from "../ports/service-catalog.js";

export type CatalogRecord = CatalogEntryView;

export const toCatalogRecord = (entry: CatalogEntry): CatalogRecord => ({
  name: entry.name,
  displayName: entry.displayName,
  purpose: entry.purpose,
  placement: entry.placement ? { ...entry.placement } : null,
  docs: entry.docs.map((d) => ({ title: d.title, ref: d.ref })),
  backup: entry.backup ? { ...entry.backup } : null,
  notes: entry.notes,
  dependsOn: (entry.dependsOn ?? []).map((d) => ({ service: d.service, label: d.label })),
  ...(entry.household ? { household: { ...entry.household } } : {}),
  version: entry.version,
  updatedAt: entry.updatedAt.toISOString(),
  updatedBy: entry.updatedBy,
  sourceId: entry.sourceId,
});

const pathOf = (path: readonly PropertyKey[]): string => path.map(String).join(".");

/** Parses a stored record. Never guesses: a failure carries the field paths, not the values. */
export const parseCatalogRecord = (
  raw: unknown,
): { ok: true; entry: CatalogEntry } | { ok: false; reason: string } => {
  const r = catalogEntrySchema.safeParse(raw);
  if (!r.success) {
    const paths = [...new Set(r.error.issues.map((i) => pathOf(i.path) || "(entry)"))];
    return { ok: false, reason: `invalid fields: ${paths.join(", ")}` };
  }
  const updatedAt = new Date(r.data.updatedAt);
  if (Number.isNaN(updatedAt.getTime())) return { ok: false, reason: "invalid fields: updatedAt" };
  return { ok: true, entry: { ...r.data, updatedAt } };
};

/** Throws `PortError("Invalid")` naming the offending fields, never their values. */
export const validateCatalogInput = (input: CatalogEntryInput): void => {
  const bad: string[] = [];
  if (!catalogNameSchema.safeParse(input.name).success) bad.push("name");
  const { name: _name, ...fields } = input;
  const r = catalogFieldsSchema.safeParse(fields);
  if (!r.success) for (const i of r.error.issues) bad.push(pathOf(i.path) || "(entry)");
  if (bad.length > 0) {
    throw new PortError("Invalid", `invalid catalog entry: ${[...new Set(bad)].join(", ")}`);
  }
};
