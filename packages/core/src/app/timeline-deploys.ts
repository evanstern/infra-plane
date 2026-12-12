// The deploy event source (spec 058, FR-005): `deploy.started` when a deploy begins and
// `deploy.succeeded` or `deploy.failed` when it ends, linked to the stack's page. Records are
// written by the system, so an actor filter for anyone else matches nothing.
import type { TimelineOutcome } from "@infra-plane/contracts";
import {
  compareNewestFirst,
  type EntityKey,
  isBefore,
  type TimelineEvent,
} from "../domain/timeline.js";
import type { DeployService } from "./deploys.js";
import type { EventSource, SourceQuery, SourceResult } from "./timeline.js";

export const DEPLOY_SOURCE_NAME = "deploys";

const KINDS = ["deploy.started", "deploy.succeeded", "deploy.failed"] as const;
type DeployKind = (typeof KINDS)[number];

export const createDeployEventSource = (deploys: Pick<DeployService, "all">): EventSource => ({
  name: DEPLOY_SOURCE_NAME,
  kinds: [...KINDS],

  async list(q: SourceQuery): Promise<SourceResult> {
    if (q.actor !== undefined && q.actor !== "system") return { events: [] };
    let records: Awaited<ReturnType<typeof deploys.all>>;
    try {
      records = await deploys.all();
    } catch {
      return { events: [], unreachable: [DEPLOY_SOURCE_NAME] };
    }
    const from = q.from?.getTime();
    const to = q.to?.getTime();
    const events: TimelineEvent[] = [];
    const push = (
      id: string,
      at: string,
      kind: DeployKind,
      summary: string,
      outcome: TimelineOutcome,
      r: { host: string; stack: string; planId: string },
    ): void => {
      if (q.kinds !== undefined && !q.kinds.includes(kind)) return;
      const t = Date.parse(at);
      if (from !== undefined && t < from) return;
      if (to !== undefined && t > to) return;
      const entity = `stack:${r.host}/${r.stack}` as EntityKey;
      if (q.entity !== undefined && q.entity !== entity) return;
      const e: TimelineEvent = {
        id,
        at,
        kind,
        actor: { kind: "system" },
        via: null,
        summary: summary.slice(0, 160),
        entity,
        outcome,
        link: `/plans/${encodeURIComponent(r.planId)}`,
        source: DEPLOY_SOURCE_NAME,
      };
      if (q.before && !isBefore(e, q.before)) return;
      events.push(e);
    };
    for (const r of records) {
      const what = r.kind === "rollback" ? "Rollback" : "Deploy";
      const rev = r.revision.slice(0, 12);
      push(
        `deploy:${r.id}:started`,
        r.startedAt,
        "deploy.started",
        `${what} of ${r.stack} to ${rev} started by ${r.actor}`,
        "running",
        r,
      );
      if (r.outcome !== "running" && r.finishedAt !== null) {
        const ok = r.outcome === "succeeded";
        push(
          `deploy:${r.id}:${r.outcome}`,
          r.finishedAt,
          ok ? "deploy.succeeded" : "deploy.failed",
          `${what} of ${r.stack} to ${rev} ${ok ? "succeeded" : "failed"}`,
          ok ? "ok" : "failed",
          r,
        );
      }
    }
    return { events: events.sort(compareNewestFirst).slice(0, q.limit) };
  },
});
