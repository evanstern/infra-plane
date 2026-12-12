// drift.detected (spec 056, SPEC 7.3): a stack whose running state, on-host files or declaration
// disagree with what is declared. Can wait a week; the next action opens the stack's Changes tab,
// which shows the declared, on-host and running images side by side. Reported per stack, so one
// stack with several findings is one item.
import type { DriftFinding, StackDrift } from "@infra-plane/contracts";
import { type EvidenceRow, fingerprintOf, type InboxItem } from "../../../domain/inbox.js";
import { isDrifted } from "../../drift-join.js";
import type { InboxKind } from "../types.js";

const DRIFT_REPORT = { label: "Drift report", href: "/estate/reports/drift" } as const;

const factOf = (f: DriftFinding): string => {
  const u = f.unit;
  switch (f.kind) {
    case "undeclared":
      return "Running here and declared nowhere";
    case "not-running":
      return "Declared, but nothing of it is running";
    case "image-differs":
      return `${u}: declared ${f.declared}, running ${f.actual}`;
    case "unit-missing":
      return `${u}: declared${f.declared ? ` (${f.declared})` : ""} but not running`;
    case "unit-extra":
      return `${u}: running ${f.actual}, not declared`;
    case "host-differs":
      return `Declared on ${f.declared}, running on ${f.actual}`;
    case "on-host-differs":
      return u === null
        ? f.actual === null
          ? "Declared, but not on the host's disk"
          : "On the host's disk, but not declared"
        : `${u}: declared ${f.declared ?? "nowhere"}, on the host's disk ${f.actual ?? "nowhere"}`;
    case "conflicting-declarations":
      return `Sources disagree: ${f.declared} versus ${f.actual}`;
    case "unresolved-variable":
      return `${u}: declared ${f.declared} holds an unresolved variable; running ${f.actual}`;
  }
};

const itemOf = (
  s: StackDrift,
  report: NonNullable<Parameters<InboxKind["collect"]>[0]["drift"]>,
): InboxItem => {
  const key = `${s.host}/${s.stack}`;
  const href = `/estate/stacks/${encodeURIComponent(key)}`;
  const at = new Date(report.readAt);
  const evidence: EvidenceRow[] = s.findings.map((f) => {
    const src = report.sources.find((x) => x.id === f.sourceId);
    return {
      fact: factOf(f),
      source: `drift: ${f.sourceId ?? "runtime"}`,
      at,
      stale: src ? !src.ok : false,
    };
  });
  const worst = [s.declared, s.onHost, s.running].includes("drifted") ? "drifted" : "missing";
  return {
    id: `drift.detected:${key}`,
    kind: "drift.detected",
    group: "this-week",
    pill: { family: "Drift", state: worst },
    title: `Stack ${s.stack} differs from what is declared`,
    entity: { kind: "stack", id: key, name: s.stack, href },
    since: null,
    sinceWord: "found",
    deadline: null,
    rankReason: `This week: stack ${s.stack} on ${s.host} does not match its declaration; the next read may change that.`,
    fingerprint: fingerprintOf([
      "drift.detected",
      key,
      s.declared,
      s.onHost,
      s.running,
      ...s.findings.map((f) => [f.kind, f.unit, f.declared, f.actual]),
    ]),
    action: { label: "Open the Changes tab", href: `${href}/changes` },
    secondary: null,
    evidence,
    report: DRIFT_REPORT,
    note: null,
  };
};

export const driftDetected: InboxKind = {
  id: "drift.detected",
  group: "this-week",
  collect: (ctx) => {
    const report = ctx.drift;
    if (!report) return [];
    return report.stacks.filter(isDrifted).map((s) => itemOf(s, report));
  },
};
