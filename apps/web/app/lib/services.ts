// Services as the web shows them (spec 046): addresses, matrix headings, which cells are gaps, the
// placement in words, which tabs a service has, and the edit form's state and validation. Pure: no
// React, no fetching.
import {
  CATALOG_DEPENDS_ON_LABEL_MAX,
  CATALOG_DEPENDS_ON_MAX,
  CATALOG_DOCS_MAX,
  CATALOG_NAME_PATTERN,
  CATALOG_NOTES_MAX,
  CATALOG_PURPOSE_MAX,
  type CatalogEntryView,
  type CatalogPutRequest,
  type CoverageCell,
  type CoverageColumn,
  type CoverageRow,
  HOUSEHOLD_DESCRIPTION_MAX,
  HOUSEHOLD_NAME_MAX,
  type Placement,
} from "@infra-plane/contracts";
import { parseStackKey } from "~/lib/runtime";

/** `/estate/services/:service` and its tabs. */
export const serviceAddress = (name: string, tab?: string): string =>
  `/estate/services/${encodeURIComponent(name)}${tab ? `/${tab}` : ""}`;

export const NEW_SERVICE_ADDRESS = "/estate/services/new";

export const COLUMN_LABELS: Readonly<Record<CoverageColumn, string>> = {
  "needs-you": "Needs you",
  monitored: "Monitored",
  "backed-up": "Backed up",
  "restore-tested": "Restore-tested",
  expiry: "Expiry",
  documented: "Documented",
  "image-pinned": "Image-pinned",
  "log-capped": "Log-capped",
};

/** Where a column heading links: Monitored to the Health report, the backup columns to the Backups report. */
export function columnHeadingHref(column: CoverageColumn): string | null {
  if (column === "monitored") return "/estate/reports/health";
  if (column === "backed-up" || column === "restore-tested") return "/estate/reports/backups";
  if (column === "expiry") return "/estate/reports/expiry";
  return null;
}

// States of a cell's own family that are not a coverage gap: what the matrix calls fine.
const FINE: Readonly<Record<string, ReadonlySet<string>>> = {
  coverage: new Set(["covered", "not-applicable"]),
  check: new Set(["up"]),
  verification: new Set(["verified"]),
  "restore-proof": new Set(["passed"]),
  expiry: new Set(["valid"]),
};

/** True for a cell that is a gap: a coverage gap, a backup flag, or a check or proof that is not fine. */
export function isGapCell(cell: Pick<CoverageCell, "family" | "state">): boolean {
  if (cell.family === "count") return false;
  if (cell.family === "backup-flag") return true;
  const fine = FINE[cell.family];
  return fine ? !fine.has(cell.state) : false;
}

export const gapCells = (row: CoverageRow): CoverageCell[] => row.cells.filter(isGapCell);

/** The placement in words, for the page and the form. */
export function placementText(placement: Placement): string {
  if (!placement) return "not placed";
  if ("stack" in placement) {
    const parsed = parseStackKey(placement.stack);
    return parsed ? `stack ${parsed.stack} on ${parsed.host}` : `stack ${placement.stack}`;
  }
  if ("host" in placement) return `host ${placement.host}`;
  return `VM ${placement.vmid}`;
}

/** The health and timeline entity key of a placement; null when the service is not placed. */
export function placementEntityKey(placement: Placement): string | null {
  if (!placement) return null;
  if ("stack" in placement) return `stack:${placement.stack}`;
  if ("host" in placement) return `host:${placement.host}`;
  return `vm:${placement.vmid}`;
}

/** The backup subject a service answers to: the one it declares, else `service:<name>`. */
export function backupSubjectKey(entry: Pick<CatalogEntryView, "name" | "backup">): string | null {
  if (entry.backup?.expected === "none") return null;
  return entry.backup?.expected === "subject" ? entry.backup.subject : `service:${entry.name}`;
}

/** The entity the Changes tab filters on: the stack when the service has one, else the service. */
export function changesEntityKey(entry: Pick<CatalogEntryView, "name" | "placement">): string {
  const p = entry.placement;
  return p && "stack" in p ? `stack:${p.stack}` : `service:${entry.name}`;
}

/** The tab ids a service has: Overview and Changes always; the others only with content. */
export function serviceTabs(has: {
  backups: boolean;
  health: boolean;
  logs: boolean;
  docs: boolean;
  /** The entity has a dependency edge (spec 055). */
  dependencies?: boolean;
  /** The entity has a secret row (spec 057). */
  secrets?: boolean;
  /** A proxy instance is mapped to the service (spec 074). */
  routes?: boolean;
  /** A DNS instance is mapped to the service (spec 074). */
  records?: boolean;
}): string[] {
  return [
    "overview",
    ...(has.backups ? ["backups"] : []),
    ...(has.health ? ["health"] : []),
    "changes",
    ...(has.dependencies ? ["dependencies"] : []),
    ...(has.secrets ? ["secrets"] : []),
    ...(has.routes ? ["routes"] : []),
    ...(has.records ? ["dns-records"] : []),
    ...(has.logs ? ["logs"] : []),
    ...(has.docs ? ["docs"] : []),
  ];
}

// ---- The edit form ----

export type PlacementKind = "none" | "stack" | "host" | "vmid";
export type BackupKind = "undeclared" | "subject" | "none";

export interface ServiceFormState {
  name: string;
  displayName: string;
  purpose: string;
  placementKind: PlacementKind;
  placementValue: string;
  docs: { title: string; ref: string }[];
  backupKind: BackupKind;
  /** The subject key, or the reason when `backupKind` is "none". */
  backupValue: string;
  notes: string;
  /** Declared service links (spec 055); carried through a save until the form edits them. */
  dependsOn: { service: string; label: string }[];
  /** Whether the service is listed on the household status page (spec 133). */
  householdShow: boolean;
  /** The friendly name shown there; empty uses the display name. */
  householdName: string;
  householdDescription: string;
}

/** The form's starting state: an entry's values, or empty for a new service. */
export function formFromEntry(entry: CatalogEntryView | null): ServiceFormState {
  if (!entry) {
    return {
      name: "",
      displayName: "",
      purpose: "",
      placementKind: "none",
      placementValue: "",
      docs: [],
      backupKind: "undeclared",
      backupValue: "",
      notes: "",
      dependsOn: [],
      householdShow: false,
      householdName: "",
      householdDescription: "",
    };
  }
  const p = entry.placement;
  const placement: Pick<ServiceFormState, "placementKind" | "placementValue"> = !p
    ? { placementKind: "none", placementValue: "" }
    : "stack" in p
      ? { placementKind: "stack", placementValue: p.stack }
      : "host" in p
        ? { placementKind: "host", placementValue: p.host }
        : { placementKind: "vmid", placementValue: String(p.vmid) };
  const b = entry.backup;
  const backup: Pick<ServiceFormState, "backupKind" | "backupValue"> = !b
    ? { backupKind: "undeclared", backupValue: "" }
    : b.expected === "subject"
      ? { backupKind: "subject", backupValue: b.subject }
      : { backupKind: "none", backupValue: b.reason };
  return {
    name: entry.name,
    displayName: entry.displayName ?? "",
    purpose: entry.purpose,
    ...placement,
    docs: entry.docs.map((d) => ({ title: d.title, ref: d.ref })),
    ...backup,
    notes: entry.notes,
    dependsOn: entry.dependsOn.map((d) => ({ service: d.service, label: d.label })),
    householdShow: entry.household?.show === true,
    householdName: entry.household?.name ?? "",
    householdDescription: entry.household?.description ?? "",
  };
}

export const validateServiceName = (name: string): string | null =>
  CATALOG_NAME_PATTERN.test(name)
    ? null
    : "Use lower-case letters, digits and hyphens, starting with a letter or digit (63 characters at most).";

const SUBJECT_KEY = /^(vm:[1-9][0-9]*|service:.+)$/;

export type FormResult =
  | { ok: true; name: string; request: CatalogPutRequest }
  | {
      ok: false;
      errors: Partial<
        Record<
          | "name"
          | "purpose"
          | "placement"
          | "docs"
          | "backup"
          | "notes"
          | "dependsOn"
          | "householdName"
          | "householdDescription",
          string
        >
      >;
    };

/** Turns the form into the PUT body, or says per field what is wrong. `expectedVersion` null creates. */
export function entryFromForm(form: ServiceFormState, expectedVersion: number | null): FormResult {
  const errors: Record<string, string> = {};
  const name = form.name.trim();
  const nameError = validateServiceName(name);
  if (nameError) errors.name = nameError;

  const purpose = form.purpose.trim();
  if (purpose.length > CATALOG_PURPOSE_MAX) {
    errors.purpose = `At most ${CATALOG_PURPOSE_MAX} characters.`;
  }
  const notes = form.notes.trim();
  if (notes.length > CATALOG_NOTES_MAX) errors.notes = `At most ${CATALOG_NOTES_MAX} characters.`;

  let placement: Placement = null;
  const value = form.placementValue.trim();
  if (form.placementKind === "stack") {
    if (/^[^/\s]+\/[^/\s]+$/.test(value)) placement = { stack: value };
    else errors.placement = "Write the stack as <host>/<stack>.";
  } else if (form.placementKind === "host") {
    if (value) placement = { host: value };
    else errors.placement = "Name the host.";
  } else if (form.placementKind === "vmid") {
    if (/^[1-9][0-9]*$/.test(value)) placement = { vmid: Number(value) };
    else errors.placement = "A VM id is a whole number above zero.";
  }

  const docs: { title: string; ref: string }[] = [];
  for (const d of form.docs) {
    const title = d.title.trim();
    const ref = d.ref.trim();
    if (!title && !ref) continue;
    if (!title || !ref) {
      errors.docs = "Each document needs a title and a reference (a URL or akashic:<id>).";
      break;
    }
    docs.push({ title, ref });
  }
  if (docs.length > CATALOG_DOCS_MAX) errors.docs = `At most ${CATALOG_DOCS_MAX} documents.`;

  let backup: CatalogPutRequest["backup"] = null;
  const bv = form.backupValue.trim();
  if (form.backupKind === "subject") {
    if (SUBJECT_KEY.test(bv)) backup = { expected: "subject", subject: bv };
    else errors.backup = "Write the subject as vm:<id> or service:<name>.";
  } else if (form.backupKind === "none") {
    if (bv) backup = { expected: "none", reason: bv };
    else errors.backup = "Say why backups are not needed.";
  }

  const dependsOn: { service: string; label: string }[] = [];
  for (const d of form.dependsOn) {
    const service = d.service.trim();
    const label = d.label.trim();
    if (!service && !label) continue;
    if (!service || !label) {
      errors.dependsOn = "Each dependency needs a service and a label (such as reads or calls).";
      break;
    }
    if (!CATALOG_NAME_PATTERN.test(service)) {
      errors.dependsOn = `${service}: ${validateServiceName(service)}`;
      break;
    }
    if (service === name) {
      errors.dependsOn = "A service cannot depend on itself.";
      break;
    }
    if (label.length > CATALOG_DEPENDS_ON_LABEL_MAX) {
      errors.dependsOn = `A label is at most ${CATALOG_DEPENDS_ON_LABEL_MAX} characters.`;
      break;
    }
    dependsOn.push({ service, label });
  }
  if (dependsOn.length > CATALOG_DEPENDS_ON_MAX && !errors.dependsOn) {
    errors.dependsOn = `At most ${CATALOG_DEPENDS_ON_MAX} dependencies.`;
  }

  const householdName = form.householdName.trim();
  const householdDescription = form.householdDescription.trim();
  if (householdName.length > HOUSEHOLD_NAME_MAX) {
    errors.householdName = `At most ${HOUSEHOLD_NAME_MAX} characters.`;
  }
  if (householdDescription.length > HOUSEHOLD_DESCRIPTION_MAX) {
    errors.householdDescription = `At most ${HOUSEHOLD_DESCRIPTION_MAX} characters.`;
  }
  // Not listed and nothing written for it: no block at all, so the entry stays as it was.
  const household =
    form.householdShow || householdName || householdDescription
      ? {
          show: form.householdShow,
          ...(householdName ? { name: householdName } : {}),
          ...(householdDescription ? { description: householdDescription } : {}),
        }
      : null;

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    name,
    request: {
      displayName: form.displayName.trim() || null,
      purpose,
      placement,
      docs,
      backup,
      notes,
      dependsOn,
      household,
      expectedVersion,
    },
  };
}
