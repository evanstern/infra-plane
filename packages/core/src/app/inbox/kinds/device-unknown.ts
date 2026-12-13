// Inbox kind device.unknown (spec 129, ADR-0120): a device on the network no known entity accounts
// for. Urgency When you can. The item's evidence body carries the Adopt and Ignore forms; the
// buttons plan a `device.adopt` or `device.ignore` and open the plan, and nothing changes until an
// operator approves it. An ignored device returns as a new item that says what changed.
import type { DeviceView } from "@infra-plane/contracts";
import { type EvidenceRow, fingerprintOf, type InboxItem } from "../../../domain/inbox.js";
import type { CollectContext, InboxKind } from "../types.js";

const REPORT = { label: "Estate", href: "/estate" } as const;

const itemOf = (d: DeviceView): InboxItem => {
  const label = d.name ?? d.hostname ?? d.ip ?? d.mac ?? d.key;
  const href = `/estate/devices/${encodeURIComponent(d.key)}`;
  const at = new Date(d.lastSeen);
  const row = (fact: string): EvidenceRow => ({
    fact,
    source: `discovery: ${d.sources.join(", ") || "unknown"}`,
    at,
    stale: false,
  });
  const rows: EvidenceRow[] = [
    row(`MAC: ${d.mac ?? "not seen"}`),
    row(`Address: ${d.ip ?? "not seen"}`),
    ...(d.hostname ? [row(`Hostname: ${d.hostname}`)] : []),
    ...(d.vendor ? [row(`Vendor: ${d.vendor}`)] : []),
    ...(d.ports ? [row(`Open ports: ${d.ports.join(", ") || "none"}`)] : []),
    row(`First seen ${d.firstSeen}, last seen ${d.lastSeen}`),
    ...(d.returnedBecause ? [row(`Returned after an ignore: ${d.returnedBecause}`)] : []),
  ];
  return {
    id: `device.unknown:${d.key}`,
    kind: "device.unknown",
    group: "when-you-can",
    pill: { family: "Device", state: "unknown" },
    title: d.returnedBecause
      ? `Ignored device changed: ${label}`
      : `Unknown device found: ${label}`,
    entity: { kind: "device", id: d.key, name: label, href },
    since: new Date(d.firstSeen),
    sinceWord: "first seen",
    deadline: null,
    rankReason: `When you can: nothing known accounts for ${label}; adopt it into the catalog or ignore it.`,
    fingerprint: fingerprintOf(["device.unknown", d.key, d.returnedBecause, d.ports]),
    action: { label: "Adopt", href: `${href}?adopt=1` },
    secondary: { label: "Ignore", href: `${href}?ignore=1` },
    evidence: rows,
    report: REPORT,
    note: "Adopt writes a catalog entry and Ignore hides the device until it changes; each is a plan an operator approves.",
  };
};

export const deviceUnknown: InboxKind = {
  id: "device.unknown",
  group: "when-you-can",
  collect: (ctx: CollectContext) =>
    (ctx.devices ?? []).filter((d) => d.state === "unknown").map(itemOf),
};
