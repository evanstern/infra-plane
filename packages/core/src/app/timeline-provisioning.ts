// The provisioning event source (spec 076): `vm.proposed` for each stored VM proposal, and
// `iac.applied` / `iac.apply-failed` for each stored apply record. Both are read models over
// records the system wrote, so an actor filter for anyone else matches nothing. A stale apply is
// not an event: nothing was applied.
import {
  compareNewestFirst,
  type EntityKey,
  isBefore,
  type TimelineEvent,
} from "../domain/timeline.js";
import type { ProvisioningService } from "./provisioning/service.js";
import type { EventSource, SourceQuery, SourceResult } from "./timeline.js";

export const PROVISIONING_SOURCE_NAME = "provisioning";

const KINDS = ["vm.proposed", "iac.applied", "iac.apply-failed"] as const;

export const createProvisioningEventSource = (
  provisioning: Pick<ProvisioningService, "list" | "listApplies">,
): EventSource => ({
  name: PROVISIONING_SOURCE_NAME,
  kinds: [...KINDS],

  async list(q: SourceQuery): Promise<SourceResult> {
    if (q.actor !== undefined && q.actor !== "system") return { events: [] };
    let proposals: Awaited<ReturnType<typeof provisioning.list>>;
    let applies: Awaited<ReturnType<typeof provisioning.listApplies>>;
    try {
      [proposals, applies] = await Promise.all([
        provisioning.list(),
        provisioning.listApplies(500),
      ]);
    } catch {
      return { events: [], unreachable: [PROVISIONING_SOURCE_NAME] };
    }
    const from = q.from?.getTime();
    const to = q.to?.getTime();
    const events: TimelineEvent[] = [];
    const take = (e: TimelineEvent): void => {
      if (q.kinds !== undefined && !q.kinds.includes(e.kind)) return;
      const t = Date.parse(e.at);
      if (from !== undefined && t < from) return;
      if (to !== undefined && t > to) return;
      if (q.entity !== undefined && q.entity !== e.entity) return;
      if (q.before && !isBefore(e, q.before)) return;
      events.push(e);
    };
    for (const p of proposals) {
      take({
        id: `provisioning:proposal:${p.id}`,
        at: p.createdAt,
        kind: "vm.proposed",
        actor: { kind: "system" },
        via: null,
        summary: `VM ${p.name} proposed (pull request ${p.pr.url})`.slice(0, 160),
        entity: null,
        outcome: "ok",
        link: null,
        source: PROVISIONING_SOURCE_NAME,
      });
    }
    for (const a of applies) {
      if (a.outcome === "stale") continue;
      const ok = a.outcome === "applied";
      const c = a.counts;
      take({
        id: `provisioning:apply:${a.id}`,
        at: a.createdAt,
        kind: ok ? "iac.applied" : "iac.apply-failed",
        actor: { kind: "system" },
        via: null,
        summary: (ok
          ? `IaC applied to ${a.workspace} (${c.add} added, ${c.change} changed, ${c.destroy} destroyed)`
          : `IaC apply to ${a.workspace} failed${a.errorWord ? ` (${a.errorWord})` : ""}`
        ).slice(0, 160),
        entity: null as EntityKey | null,
        outcome: ok ? "ok" : "failed",
        link: `/plans/${encodeURIComponent(a.planId)}`,
        source: PROVISIONING_SOURCE_NAME,
      });
    }
    return { events: events.sort(compareNewestFirst).slice(0, q.limit) };
  },
});
