// The context engine event source (spec 085 D6): state changes derived from the engine-call
// records, one event per change ("became unreachable", "answering again", "became slow", "no
// longer slow"). Read models; none is stored. The engine's name is its entity key `engine:<name>`.
import type { TimelineKind, TimelineOutcome } from "@infra-plane/contracts";
import {
  compareNewestFirst,
  type EntityKey,
  isBefore,
  type TimelineEvent,
} from "../domain/timeline.js";
import type { ContextEngineService } from "./engines/service.js";
import type { EventSource, SourceQuery, SourceResult } from "./timeline.js";

export const ENGINE_SOURCE_NAME = "context-engines";

const KINDS = [
  "engine.unreachable",
  "engine.recovered",
  "engine.slow",
  "engine.slow-cleared",
] as const satisfies readonly TimelineKind[];

const WORDS: Readonly<Record<(typeof KINDS)[number], { text: string; outcome: TimelineOutcome }>> =
  {
    "engine.unreachable": { text: "became unreachable", outcome: "failed" },
    "engine.recovered": { text: "is answering again", outcome: "ok" },
    "engine.slow": { text: "became slow", outcome: "unknown" },
    "engine.slow-cleared": { text: "is no longer slow", outcome: "ok" },
  };

export const createEngineEventSource = (
  engines: Pick<ContextEngineService, "stateChanges">,
): EventSource => ({
  name: ENGINE_SOURCE_NAME,
  kinds: KINDS,
  async list(q: SourceQuery): Promise<SourceResult> {
    // Changes are made by the observation of calls, not by an actor.
    if (q.actor !== undefined && q.actor !== "system") return { events: [] };
    let filterName: string | undefined;
    if (q.entity !== undefined) {
      if (!q.entity.startsWith("engine:")) return { events: [] };
      filterName = q.entity.slice("engine:".length);
    }
    const from = q.from?.getTime();
    const to = q.to?.getTime();
    let changes: Awaited<ReturnType<typeof engines.stateChanges>>;
    try {
      changes = await engines.stateChanges(filterName);
    } catch {
      return { events: [], unreachable: [ENGINE_SOURCE_NAME] };
    }
    const events: TimelineEvent[] = [];
    for (const c of changes) {
      if (q.kinds !== undefined && !q.kinds.includes(c.kind)) continue;
      const t = Date.parse(c.at);
      if (from !== undefined && t < from) continue;
      if (to !== undefined && t > to) continue;
      const word = WORDS[c.kind];
      const event: TimelineEvent = {
        id: `engine:${encodeURIComponent(c.engine)}:${c.seq}:${c.kind}`,
        at: c.at,
        kind: c.kind,
        actor: { kind: "system" },
        via: null,
        summary: `${c.engine} ${word.text}`.slice(0, 160),
        entity: `engine:${c.engine}` as EntityKey,
        outcome: word.outcome,
        link: `/estate/engines/${encodeURIComponent(c.engine)}`,
        source: ENGINE_SOURCE_NAME,
      };
      if (q.before && !isBefore(event, q.before)) continue;
      events.push(event);
    }
    return { events: events.sort(compareNewestFirst).slice(0, q.limit) };
  },
});
