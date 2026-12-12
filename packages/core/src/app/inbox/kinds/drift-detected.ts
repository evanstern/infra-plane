// drift.detected (spec 056, SPEC 7.3): a stack whose running state, on-host files or declaration
// disagree with what is declared, or (spec 073) whose runner's check mode shows a change at its last
// deploy. Can wait a week; the next action opens the stack's Changes tab,
// which shows the declared, on-host and running images side by side. Reported per stack, so one
// stack with several findings is one item.
import type {
  DriftCheckStack,
  DriftFinding,
  DriftReport,
  StackDrift,
} from "@infra-plane/contracts";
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
  report: DriftReport | undefined,
  config: DriftCheckStack | undefined,
  checkedAt: Date | null,
): InboxItem => {
  const key = `${s.host}/${s.stack}`;
  const href = `/estate/stacks/${encodeURIComponent(key)}`;
  const at = new Date(report?.readAt ?? checkedAt ?? 0);
  const stackEvidence: EvidenceRow[] = isDrifted(s)
    ? s.findings.map((f) => {
        const src = report?.sources.find((x) => x.id === f.sourceId);
        return {
          fact: factOf(f),
          source: `drift: ${f.sourceId ?? "runtime"}`,
          at,
          stale: src ? !src.ok : false,
          kind: "stack" as const,
        };
      })
    : [];
  // Config evidence (spec 073): the runner's check mode showed a diff at the last deployed revision.
  const configDrift =
    config && checkedAt && config.config.state === "drifted" ? config.config : null;
  const configEvidence: EvidenceRow[] =
    configDrift && checkedAt
      ? [
          {
            fact: `Config management: check mode shows a change at revision ${configDrift.revision ?? "unknown"}`,
            source: "drift check: config",
            at: checkedAt,
            stale: false,
            kind: "config" as const,
          },
        ]
      : [];
  const kinds = [
    stackEvidence.length > 0 || isDrifted(s) ? "stack" : null,
    configEvidence.length > 0 ? "config" : null,
  ].filter((k): k is "stack" | "config" => k !== null);
  const worst = [s.declared, s.onHost, s.running].includes("drifted") ? "drifted" : "missing";
  return {
    id: `drift.detected:${key}`,
    kind: "drift.detected",
    group: "this-week",
    pill: { family: "Drift", state: isDrifted(s) ? worst : "drifted" },
    title: isDrifted(s)
      ? `Stack ${s.stack} differs from what is declared`
      : `Stack ${s.stack} differs from its last deploy`,
    entity: { kind: "stack", id: key, name: s.stack, href },
    since: null,
    sinceWord: "found",
    deadline: null,
    rankReason: `This week: stack ${s.stack} on ${s.host} does not match its ${
      kinds.length === 2
        ? "declaration or its last deploy"
        : kinds[0] === "config"
          ? "last deploy"
          : "declaration"
    } (${kinds.join(" and ")} evidence); the next read may change that.`,
    fingerprint: fingerprintOf([
      "drift.detected",
      key,
      s.declared,
      s.onHost,
      s.running,
      ...s.findings.map((f) => [f.kind, f.unit, f.declared, f.actual]),
      ...(configDrift ? [["config", configDrift.revision, configDrift.diff]] : []),
    ]),
    action: { label: "Open the Changes tab", href: `${href}/changes` },
    secondary: null,
    evidence: [...stackEvidence, ...configEvidence],
    report: DRIFT_REPORT,
    note: null,
  };
};

export const driftDetected: InboxKind = {
  id: "drift.detected",
  group: "this-week",
  collect: (ctx) => {
    const report = ctx.drift;
    const check = ctx.driftCheck;
    const checkedAt = check ? new Date(check.finishedAt) : null;
    const configOf = new Map((check?.stacks ?? []).map((c) => [c.key, c]));
    const out: InboxItem[] = [];
    const seen = new Set<string>();
    for (const s of report?.stacks ?? []) {
      const key = `${s.host}/${s.stack}`;
      const config = configOf.get(key);
      const configDrifted = config?.config.state === "drifted" && config.skipped === null;
      if (!isDrifted(s) && !configDrifted) continue;
      seen.add(key);
      out.push(itemOf(s, report, configDrifted ? config : undefined, checkedAt));
    }
    // A stack the live report no longer lists but the check found drifted by config still counts.
    for (const c of check?.stacks ?? []) {
      if (seen.has(c.key) || c.config.state !== "drifted" || c.skipped !== null) continue;
      out.push(itemOf(c.stack, undefined, c, checkedAt));
    }
    return out;
  },
};
