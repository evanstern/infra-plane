// Alert-intake formats (ADR-0029, spec 059): `generic` (infra-plane's own JSON) and `alertmanager`
// (the webhook v4 payload). Pure parsers behind the AlertIntakeFormat port. A bad payload throws
// PortError("Invalid", "<field>: <why>"); a rejected value is never echoed.
import { createHash } from "node:crypto";
import { genericIntakeBodySchema, INTAKE_MAX_ALERTS } from "@infra-plane/contracts";
import {
  type AlertIntakeFormat,
  type IntakeAlert,
  type IntakeSeverity,
  PortError,
} from "@infra-plane/core";

const invalid = (field: string, why: string): PortError =>
  new PortError("Invalid", `${field}: ${why}`);

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** First 16 hex characters of a SHA-256 over the name and the labels sorted by key. */
const hashOf = (name: string, labels: Readonly<Record<string, string>>): string => {
  const sorted = Object.entries(labels).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return createHash("sha256")
    .update(JSON.stringify([name, sorted]))
    .digest("hex")
    .slice(0, 16);
};

const labelsOf = (field: string, v: unknown): Record<string, string> => {
  if (v === undefined || v === null) return {};
  if (!isRecord(v)) throw invalid(field, "must be an object of strings");
  const out: Record<string, string> = {};
  for (const [k, val] of Object.entries(v)) {
    if (typeof val !== "string") throw invalid(`${field}.${k}`, "must be a string");
    out[k] = val;
  }
  return out;
};

const dateOf = (v: unknown): Date | null => {
  if (typeof v !== "string") return null;
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : new Date(t);
};

export const createGenericFormat = (): AlertIntakeFormat => ({
  kind: "generic",
  parse(body) {
    const parsed = genericIntakeBodySchema.safeParse(body);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const path = issue?.path.map(String).join(".") ?? "";
      throw invalid(path === "" ? "body" : path, issue?.message ?? "not valid");
    }
    return parsed.data.alerts.map((a, i) => {
      let startedAt: Date | null = null;
      if (a.startedAt !== undefined) {
        startedAt = dateOf(a.startedAt);
        if (startedAt === null) throw invalid(`alerts.${i}.startedAt`, "not a date");
      }
      return {
        fingerprint: a.id ?? hashOf(a.name, a.labels),
        name: a.name,
        status: a.status,
        severity: a.severity,
        summary: a.summary ?? null,
        labels: a.labels,
        startedAt,
        entityHint: a.entity ?? null,
      };
    });
  },
});

const AM_SEVERITY: Readonly<Record<string, IntakeSeverity>> = {
  critical: "critical",
  warning: "warning",
  info: "info",
};

export const createAlertmanagerFormat = (): AlertIntakeFormat => ({
  kind: "alertmanager",
  parse(body) {
    if (!isRecord(body)) throw invalid("body", "must be an object");
    if (body.version !== undefined && body.version !== "4") {
      throw invalid("version", "only webhook version 4 is supported");
    }
    const list = body.alerts;
    if (!Array.isArray(list) || list.length === 0) {
      throw invalid("alerts", "must be a non-empty list");
    }
    if (list.length > INTAKE_MAX_ALERTS) {
      throw invalid("alerts", `at most ${INTAKE_MAX_ALERTS} per request`);
    }
    return list.map((raw: unknown, i): IntakeAlert => {
      const at = `alerts.${i}`;
      if (!isRecord(raw)) throw invalid(at, "must be an object");
      if (raw.status !== "firing" && raw.status !== "resolved") {
        throw invalid(`${at}.status`, "must be firing or resolved");
      }
      const labels = labelsOf(`${at}.labels`, raw.labels);
      const name = labels.alertname;
      if (name === undefined || name === "") throw invalid(`${at}.labels.alertname`, "is missing");
      const annotations = labelsOf(`${at}.annotations`, raw.annotations);
      const fp = raw.fingerprint;
      return {
        fingerprint: typeof fp === "string" && fp !== "" ? fp : hashOf(name, labels),
        name,
        status: raw.status,
        severity: AM_SEVERITY[labels.severity ?? ""] ?? "warning",
        summary: annotations.summary ?? annotations.description ?? null,
        labels,
        // Alertmanager sends 0001-01-01 for an unset time; treat it as absent.
        startedAt: (() => {
          const d = dateOf(raw.startsAt);
          return d !== null && d.getUTCFullYear() > 1 ? d : null;
        })(),
        entityHint: labels.entity ?? null,
      };
    });
  },
});

export const INTAKE_FORMAT_KINDS = ["generic", "alertmanager"] as const;

/** Builds the format a sender's configuration names. */
export const createIntakeFormat = (kind: string): AlertIntakeFormat => {
  if (kind === "generic") return createGenericFormat();
  if (kind === "alertmanager") return createAlertmanagerFormat();
  throw new PortError("Invalid", `format: unknown intake format "${kind}"`);
};
