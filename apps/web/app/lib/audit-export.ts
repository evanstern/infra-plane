// Audit export settings form helpers (spec 123, ADR-0111): the form's state, its checks (the
// contract's own schemas, so the browser and the API agree) and the conversion to the fields a PUT
// sends. A header is a name and a secret reference (an environment variable name or a file path):
// there is no field for a secret value, and none is ever read back.
import {
  type AuditExportFields,
  type AuditExportHeader,
  type AuditExportView,
  auditExportFieldsSchema,
} from "@infra-plane/contracts";

export interface HeaderFormRow {
  name: string;
  kind: "env" | "file";
  reference: string;
  prefix: string;
}

export interface AuditExportFormState {
  adapter: "otlp-http" | "fake";
  endpoint: string;
  headers: HeaderFormRow[];
  serviceName: string;
  intervalSec: string;
  settleSec: string;
  batchRows: string;
  backfill: boolean;
  enabled: boolean;
}

export const EMPTY_HEADER: HeaderFormRow = { name: "", kind: "env", reference: "", prefix: "" };

/** The reference text the view shows (`env:NAME` or `file:/path`) split back into a row. */
const rowOf = (h: { name: string; reference: string }): HeaderFormRow => {
  const file = h.reference.startsWith("file:");
  return {
    name: h.name,
    kind: file ? "file" : "env",
    reference: h.reference.replace(/^(env|file):/, ""),
    prefix: "",
  };
};

export function formFromView(view: AuditExportView): AuditExportFormState {
  return {
    adapter: view.adapter ?? "otlp-http",
    endpoint: view.endpoint ?? "",
    headers: view.headers.map(rowOf),
    serviceName: view.serviceName,
    intervalSec: String(view.intervalSec),
    settleSec: String(view.settleSec),
    batchRows: String(view.batchRows),
    backfill: view.backfill,
    enabled: view.origin === "none" ? true : view.enabled,
  };
}

export type AuditExportFormResult =
  | { ok: true; fields: AuditExportFields }
  | { ok: false; errors: Record<string, string> };

const whole = (text: string): number =>
  /^\d+$/.test(text.trim()) ? Number(text.trim()) : Number.NaN;

/**
 * Builds the fields a save sends, or the errors to show. The PUT replaces the app's record, so the
 * result starts from the record's current overrides and sets only what the editor changed from the
 * effective values: a field the file supplies stays the file's until the editor changes it.
 */
export function fieldsFromForm(
  form: AuditExportFormState,
  view: AuditExportView,
): AuditExportFormResult {
  const errors: Record<string, string> = {};
  const endpoint = form.endpoint.trim();
  if (form.adapter === "otlp-http" && endpoint === "") {
    errors.endpoint =
      "An endpoint is required, for example https://collector.example.internal:4318.";
  }
  const headers: AuditExportHeader[] = [];
  form.headers.forEach((row, i) => {
    if (row.name.trim() === "" && row.reference.trim() === "") return;
    const ref = row.reference.trim();
    if (row.name.trim() === "") errors[`header-${i}`] = "A header needs a name.";
    else if (ref === "") errors[`header-${i}`] = "Name the variable or file that holds the value.";
    else {
      headers.push({
        name: row.name.trim(),
        ...(row.kind === "env" ? { env: ref } : { file: ref }),
        ...(row.prefix === "" ? {} : { prefix: row.prefix }),
      });
    }
  });
  for (const [key, text] of [
    ["intervalSec", form.intervalSec],
    ["settleSec", form.settleSec],
    ["batchRows", form.batchRows],
  ] as const) {
    if (Number.isNaN(whole(text))) errors[key] = "Use a whole number.";
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const base = view.overrides;
  const next: AuditExportFields = { ...base };
  const set = <K extends keyof AuditExportFields>(
    key: K,
    value: AuditExportFields[K],
    same: boolean,
  ) => {
    if (base[key] !== undefined || !same) next[key] = value;
  };
  set("adapter", form.adapter, form.adapter === view.adapter);
  if (endpoint !== "") set("endpoint", endpoint, endpoint === view.endpoint);
  const sameHeaders =
    JSON.stringify(headers.map((h) => [h.name, h.env ?? `file:${h.file}`])) ===
    JSON.stringify(view.headers.map((h) => [h.name, h.reference.replace(/^env:/, "")]));
  set("headers", headers, sameHeaders);
  set(
    "serviceName",
    form.serviceName.trim() || "infra-plane",
    form.serviceName === view.serviceName,
  );
  set("intervalSec", whole(form.intervalSec), whole(form.intervalSec) === view.intervalSec);
  set("settleSec", whole(form.settleSec), whole(form.settleSec) === view.settleSec);
  set("batchRows", whole(form.batchRows), whole(form.batchRows) === view.batchRows);
  set("backfill", form.backfill, form.backfill === view.backfill);
  set("enabled", form.enabled, view.origin !== "none" && form.enabled === view.enabled);

  const parsed = auditExportFieldsSchema.safeParse(next);
  if (!parsed.success) {
    return {
      ok: false,
      errors: { form: parsed.error.issues.map((i) => i.message).join("; ") || "Check the fields." },
    };
  }
  return { ok: true, fields: parsed.data };
}

/** The names of the fields the app's record sets, for the reset confirmation. */
export const overrideNames = (fields: AuditExportFields): string[] =>
  Object.keys(fields).filter((k) => (fields as Record<string, unknown>)[k] !== undefined);

/** `2026-12-12T12:00:00.000Z` as a short local-neutral text; null reads "never". */
export const whenText = (iso: string | null): string =>
  iso === null ? "never" : iso.replace("T", " ").replace(/\.\d+Z$/, "Z");
