// The Health report in words (spec 159): the sentence, what each check says, and the rows of Needs
// you. Pure; no React. The words come from the check's state, its time in that state and its last
// message, and from the findings the report already holds.
import type { FindingView, HealthCheckView, HealthReportView } from "@infra-plane/contracts";
import { formatDuration } from "@infra-plane/ui/lib/format";
import { entityHref, entityLabel, FINDING_LABELS, healthCheckHref } from "~/lib/health";
import { joinWhatIsWrong, reportSentence } from "~/lib/report-shape";

const forWord = (since: string | null, nowMs: number): string =>
  since === null
    ? ""
    : ` for ${formatDuration(Math.max(0, Math.round((nowMs - Date.parse(since)) / 1000)))}`;

/** One check in words: its state, for how long, and (when it failed) what it last said. */
export function checkWords(check: HealthCheckView, nowMs: number): string {
  const span = forWord(check.since, nowMs);
  const message = check.last && !check.last.success ? (check.last.message ?? "") : "";
  switch (check.state) {
    case "down":
      return joinWhatIsWrong([`Down${span}`, message]);
    case "flapping":
      return joinWhatIsWrong([`Going up and down${span}`, message]);
    case "silent":
      return joinWhatIsWrong([check.since === null ? "No result yet" : `No result${span}`]);
    case "up":
      return joinWhatIsWrong([`Up${span}`]);
  }
}

/** A finding as one phrase: what kind of problem it is, then the reason. */
const findingWords = (f: FindingView): string =>
  `${FINDING_LABELS[f.kind] ?? f.kind}: ${f.reason.replace(/\.+$/, "")}`;

export interface HealthNeed {
  readonly key: string;
  /** The check's name, or the entity for a finding that has no check. */
  readonly name: string;
  /** The entity in words, when the name is the check's. */
  readonly entity: string | null;
  readonly href: string;
  readonly why: string;
}

/** Where a check's row opens: its entity's Health tab, else its page, else the row in the report. */
export function checkRowHref(entity: string | null): string | null {
  const href = entityHref(entity);
  if (href === null) return null;
  const kind = entity?.slice(0, entity.indexOf(":"));
  return ["vm", "node", "service", "stack", "share", "engine"].includes(kind ?? "")
    ? `${href}/health`
    : href;
}

/**
 * What needs the operator: every check that is not up, in the order the server sent them (worst
 * first), each with the words of any finding about it; then the findings with no check to join,
 * critical first.
 */
export function healthNeeds(report: HealthReportView, nowMs: number): HealthNeed[] {
  const byCheck = new Map<string, FindingView[]>();
  const loose: FindingView[] = [];
  const notUp = new Set(report.checks.filter((c) => c.state !== "up").map((c) => c.id));
  for (const f of report.findings) {
    if (f.checkId !== null && notUp.has(f.checkId)) {
      byCheck.set(f.checkId, [...(byCheck.get(f.checkId) ?? []), f]);
    } else loose.push(f);
  }
  const checks = report.checks
    .filter((c) => c.state !== "up")
    .map(
      (c): HealthNeed => ({
        key: c.id,
        name: c.name,
        entity: entityLabel(c.entity),
        href: checkRowHref(c.entity) ?? healthCheckHref(c.id),
        why: joinWhatIsWrong([
          checkWords(c, nowMs),
          ...(byCheck.get(c.id) ?? []).map(findingWords),
        ]),
      }),
    );
  const findings = [...loose]
    .sort((a, b) => Number(b.severity === "critical") - Number(a.severity === "critical"))
    .map(
      (f): HealthNeed => ({
        key: f.id,
        name: entityLabel(f.entity),
        entity: null,
        href:
          (f.checkId ? healthCheckHref(f.checkId) : null) ??
          checkRowHref(f.entity) ??
          healthCheckHref(f.id),
        why: joinWhatIsWrong([findingWords(f)]),
      }),
    );
  return [...checks, ...findings];
}

/** "2 of 5 checks are up. 4 need you." `needs` is the length of the Needs you list. */
export function healthSentence(report: HealthReportView, needs: number): string {
  return reportSentence({
    inOrder: report.checks.filter((c) => c.state === "up").length,
    total: report.checks.length,
    needs,
    noun: "check",
    state: "up",
  });
}
