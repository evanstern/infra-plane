// Helpers for the Reports section and the report page (spec 054 D5). No React here.
import {
  DIGEST_SECTION_TITLES,
  type ReportPeriod,
  type ReportSection,
} from "@infra-plane/contracts";
import { formatTimeFixed } from "@infra-plane/ui/lib/format";

/** The suggested schedule the Schedules section offers (spec 054 D4): Mondays 07:00. */
export const WEEKLY_DIGEST_JOB = "digest.weekly";
export const WEEKLY_DIGEST_SUGGESTION = {
  title: "Weekly digest",
  jobKind: WEEKLY_DIGEST_JOB,
  cadence: { kind: "weekly", day: "mon", at: "07:00" },
} as const;

/** "2026-12-07 07:00 to 2026-12-14 07:00 (Zone/Name)": the period in the zone it was cut in. */
export function periodText(p: ReportPeriod): string {
  const f = { locale: "en-US", timeZone: p.timeZone };
  return `${formatTimeFixed(p.start, f)} to ${formatTimeFixed(p.end, f)} (${p.timeZone})`;
}

/** The DOM id of a fact, the anchor a citation chip scrolls to. */
export const factDomId = (sectionId: string, handle: string): string =>
  `fact-${sectionId}-${handle}`;

/** "Changed 12 · Failed 0": the counts of a Reports row, in section order. */
export function countsText(counts: readonly { id: string; total: number }[]): string {
  return counts
    .map(
      (c) =>
        `${DIGEST_SECTION_TITLES[c.id as keyof typeof DIGEST_SECTION_TITLES] ?? c.id} ${c.total}`,
    )
    .join(" · ");
}

export const sectionTotal = (s: ReportSection): number => s.facts.length + s.omitted;
