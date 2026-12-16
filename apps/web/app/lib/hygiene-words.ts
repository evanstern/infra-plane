// The Hygiene report in words (spec 159): what is pending on each host, which hosts need the
// operator, and the sentence. Pure; no React. Built from the counts the report row already holds.
import type { HygieneRow } from "@infra-plane/contracts";
import { formatAgo } from "@infra-plane/ui/lib/format";
import { HOST_ERROR_TEXT } from "~/lib/hygiene";
import { joinWhatIsWrong, reportSentence } from "~/lib/report-shape";

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/**
 * What is pending on a host, in words, most urgent first: security updates, a reboot, plain
 * updates, then a collection that did not work. Empty for a host that is tidy.
 */
export function hygieneWords(row: HygieneRow, nowMs: number): string {
  const parts: string[] = [];
  const security = row.updates?.security ?? 0;
  if (security > 0) {
    parts.push(`${count(security, "security update is", "security updates are")} waiting`);
  }
  if (row.reboot?.required) {
    parts.push(`A reboot is needed${row.reboot.reason ? `: ${row.reboot.reason}` : ""}`);
  }
  const plain = (row.updates?.pending ?? 0) - security;
  if (security === 0 && plain > 0) {
    parts.push(`${count(plain, "update is", "updates are")} waiting`);
  }
  if (row.state === "unknown") {
    const error = row.lastAttempt?.error;
    if (error) parts.push(`Not collected: ${HOST_ERROR_TEXT[error] ?? error}`);
    parts.push(
      row.collectedAt ? `Last collected ${formatAgo(row.collectedAt, nowMs)}` : "Never collected",
    );
  }
  return joinWhatIsWrong(parts);
}

/** The hosts that need the operator: security updates, a reboot, or no good collection. */
export function hygieneNeeds(rows: readonly HygieneRow[]): HygieneRow[] {
  return rows.filter(
    (r) =>
      r.state === "security" ||
      r.state === "reboot" ||
      r.state === "unknown" ||
      (r.updates?.security ?? 0) > 0 ||
      r.reboot?.required === true,
  );
}

/** "3 of 5 hosts are tidy. 2 need you." A host is tidy when its state is current. */
export function hygieneSentence(rows: readonly HygieneRow[], needs: number): string {
  return reportSentence({
    inOrder: rows.filter((r) => r.state === "current").length,
    total: rows.length,
    needs,
    noun: "host",
    state: "tidy",
  });
}
