// The network event source (spec 074, FR-007): `network.synced` and `network.sync-failed`, one per
// stored `network-sync` record, linked to the plan and tied to the instance's catalog service when
// it is mapped to one. Records are written by the system, so an actor filter for anyone else
// matches nothing.
import {
  compareNewestFirst,
  type EntityKey,
  isBefore,
  type TimelineEvent,
} from "../domain/timeline.js";
import type { NetworkService } from "./network/service.js";
import type { EventSource, SourceQuery, SourceResult } from "./timeline.js";

export const NETWORK_SOURCE_NAME = "network";

const KINDS = ["network.synced", "network.sync-failed"] as const;

export const createNetworkEventSource = (
  network: Pick<NetworkService, "history" | "serviceOf">,
): EventSource => ({
  name: NETWORK_SOURCE_NAME,
  kinds: [...KINDS],

  async list(q: SourceQuery): Promise<SourceResult> {
    if (q.actor !== undefined && q.actor !== "system") return { events: [] };
    let records: Awaited<ReturnType<typeof network.history>>;
    try {
      records = await network.history(500);
    } catch {
      return { events: [], unreachable: [NETWORK_SOURCE_NAME] };
    }
    const from = q.from?.getTime();
    const to = q.to?.getTime();
    const events: TimelineEvent[] = [];
    for (const r of records) {
      if (r.finishedAt === null) continue;
      const ok = r.outcome === "succeeded";
      const kind = ok ? "network.synced" : "network.sync-failed";
      if (q.kinds !== undefined && !q.kinds.includes(kind)) continue;
      const t = Date.parse(r.finishedAt);
      if (from !== undefined && t < from) continue;
      if (to !== undefined && t > to) continue;
      const svc = network.serviceOf(r.instance);
      const entity = svc === null ? null : (`service:${svc}` as EntityKey);
      if (q.entity !== undefined && q.entity !== entity) continue;
      const what = r.action === "route.sync" ? "Routes" : "DNS records";
      const failed = r.changes.filter((c) => !c.ok).length;
      const e: TimelineEvent = {
        id: `network:${r.id}`,
        at: r.finishedAt,
        kind,
        actor: { kind: "system" },
        via: null,
        summary: (ok
          ? `${what} of ${r.instance} synced (${r.changes.length} item${r.changes.length === 1 ? "" : "s"})`
          : `${what} sync of ${r.instance} ${r.outcome === "unknown" ? "ended unknown" : "failed"}${failed > 0 ? ` (${failed} item${failed === 1 ? "" : "s"})` : ""}`
        ).slice(0, 160),
        entity,
        outcome: ok ? "ok" : r.outcome === "unknown" ? "unknown" : "failed",
        link: `/plans/${encodeURIComponent(r.planId)}`,
        source: NETWORK_SOURCE_NAME,
      };
      if (q.before && !isBefore(e, q.before)) continue;
      events.push(e);
    }
    return { events: events.sort(compareNewestFirst).slice(0, q.limit) };
  },
});
