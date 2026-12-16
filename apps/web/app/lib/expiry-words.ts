// The Expiry report in words (spec 159): when each item ends, which items and tunnels need the
// operator, and the sentence. Pure; no React. Built on the report's own states and day counts.
import type { ExpiryItemView, ExpiryReportView, ExpiryTunnelView } from "@infra-plane/contracts";
import { formatAgo } from "@infra-plane/ui/lib/format";
import { ERROR_TEXT } from "~/lib/expiry";
import { joinWhatIsWrong, reportSentence } from "~/lib/report-shape";

const days = (n: number): string => `${n} day${n === 1 ? "" : "s"}`;

/** An item's end in words: "Expires in 5 days, on 2026-12-17", "Expired 2 days ago". */
export function itemWords(item: ExpiryItemView): string {
  const on = item.notAfter.slice(0, 10);
  const when =
    item.state === "expired"
      ? item.daysLeft >= 0
        ? "Expired today"
        : `Expired ${days(-item.daysLeft)} ago`
      : `Expires in ${item.daysLeft < 1 ? "less than a day" : days(item.daysLeft)}, on ${on}`;
  const stale =
    item.stale && item.error
      ? `Its source ${ERROR_TEXT[item.error]}, so this is the last good read`
      : "";
  return joinWhatIsWrong([when, stale]);
}

/** A tunnel in words: "Down, last seen 20m ago", "Never seen", "Up". */
export function tunnelWords(tunnel: ExpiryTunnelView, nowMs: number): string {
  if (tunnel.state === "up") return "Up.";
  if (tunnel.lastSeen === null) return "Never seen.";
  return joinWhatIsWrong([
    tunnel.state === "down" ? "Down" : "Silent",
    `Last seen ${formatAgo(tunnel.lastSeen, nowMs)}`,
  ]);
}

export const itemNeedsYou = (i: ExpiryItemView): boolean =>
  i.state === "expiring" || i.state === "expired";
export const tunnelNeedsYou = (t: ExpiryTunnelView): boolean => t.state !== "up";

/** The items soonest first (the server's order, sorted again), the tunnels by name. */
export function sortedItems(report: ExpiryReportView): ExpiryItemView[] {
  return [...report.items].sort(
    (a, b) => Date.parse(a.notAfter) - Date.parse(b.notAfter) || a.id.localeCompare(b.id),
  );
}

/** "2 of 5 items are not due soon. 3 need you." Tunnels count with the items. */
export function expirySentence(report: ExpiryReportView): string {
  const needs =
    report.items.filter(itemNeedsYou).length + report.tunnels.filter(tunnelNeedsYou).length;
  const total = report.items.length + report.tunnels.length;
  return reportSentence({
    inOrder: total - needs,
    total,
    needs,
    noun: "item",
    state: "not due soon",
  });
}
