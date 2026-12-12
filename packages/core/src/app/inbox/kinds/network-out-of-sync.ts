// network.out-of-sync (spec 074, FR-007): one item per proxy or DNS instance that has any changed,
// missing or extra row against the repository's declarations. Can wait a week; the action opens the
// instance's service page, where the Routes or DNS records tab plans the sync.
import { fingerprintOf, type InboxItem } from "../../../domain/inbox.js";
import type { InboxKind } from "../types.js";

export const networkOutOfSync: InboxKind = {
  id: "network.out-of-sync",
  group: "this-week",
  collect: (ctx) =>
    (ctx.networkDrift ?? []).map((d): InboxItem => {
      const what = d.kind === "proxy" ? "routes" : "DNS records";
      const href =
        d.service === null
          ? "/estate/services"
          : `/estate/services/${encodeURIComponent(d.service)}/${d.kind === "proxy" ? "routes" : "dns-records"}`;
      const parts = [
        d.changed > 0 ? `${d.changed} changed` : null,
        d.missing > 0 ? `${d.missing} missing` : null,
        d.extra > 0 ? `${d.extra} extra` : null,
      ].filter((p): p is string => p !== null);
      return {
        id: `network.out-of-sync:${d.instance}`,
        kind: "network.out-of-sync",
        group: "this-week",
        pill: { family: "Drift", state: "drifted" },
        title: `The ${what} of ${d.instance} differ from the repository`,
        entity: {
          kind: d.service === null ? "network" : "service",
          id: d.service ?? d.instance,
          name: d.instance,
          href,
        },
        since: null,
        sinceWord: "found",
        deadline: null,
        rankReason: `This week: ${d.instance} does not match the declared ${what} (${parts.join(", ")}).`,
        fingerprint: fingerprintOf([
          "network.out-of-sync",
          d.instance,
          d.changed,
          d.missing,
          d.extra,
        ]),
        action: { label: `Review the ${what}`, href },
        secondary: null,
        evidence: [
          {
            fact: `${d.instance}: ${parts.join(", ")}`,
            source: `network: ${d.instance}`,
            at: ctx.now,
            stale: false,
          },
        ],
        report: { label: "Estate", href: "/estate" },
        note: null,
      };
    }),
};
