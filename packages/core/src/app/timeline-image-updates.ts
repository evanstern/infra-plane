// The image-updates event source (spec 075 FR-009): `image.bump-opened`, one per bump pull request
// the operator opened from the Updates page or the assistant's confirm card, linked to the pull
// request and tied to the first stack the update names when there is one.
import {
  compareNewestFirst,
  type EntityKey,
  isBefore,
  type TimelineEvent,
} from "../domain/timeline.js";
import type { ImageUpdatesService } from "./image-updates/service.js";
import type { EventSource, SourceQuery, SourceResult } from "./timeline.js";

export const IMAGE_UPDATES_SOURCE_NAME = "image-updates";

const KIND = "image.bump-opened" as const;

export const createImageUpdatesEventSource = (
  service: Pick<ImageUpdatesService, "bumps">,
): EventSource => ({
  name: IMAGE_UPDATES_SOURCE_NAME,
  kinds: [KIND],

  async list(q: SourceQuery): Promise<SourceResult> {
    if (q.kinds !== undefined && !q.kinds.includes(KIND)) return { events: [] };
    let bumps: Awaited<ReturnType<typeof service.bumps>>;
    try {
      bumps = await service.bumps(500);
    } catch {
      return { events: [], unreachable: [IMAGE_UPDATES_SOURCE_NAME] };
    }
    const from = q.from?.getTime();
    const to = q.to?.getTime();
    const events: TimelineEvent[] = [];
    for (const b of bumps) {
      const actorKey =
        b.actor.kind === "operator"
          ? `operator:${b.actor.issuer}|${b.actor.subject}`
          : b.actor.kind === "agent"
            ? `agent:${b.actor.keyId}`
            : b.actor.kind;
      if (q.actor !== undefined && q.actor !== actorKey) continue;
      const t = Date.parse(b.at);
      if (from !== undefined && t < from) continue;
      if (to !== undefined && t > to) continue;
      const entity = b.stack ? (`stack:${b.stack.host}/${b.stack.stack}` as EntityKey) : null;
      if (q.entity !== undefined && q.entity !== entity) continue;
      const e: TimelineEvent = {
        id: `image-bump:${b.id}`,
        at: b.at,
        kind: KIND,
        actor: b.actor,
        via: null,
        summary:
          `Bump pull request #${b.proposal.number} opened for ${b.image} ${b.candidate} (${b.proposal.repo})`.slice(
            0,
            160,
          ),
        entity,
        outcome: "ok",
        link: b.proposal.url,
        source: IMAGE_UPDATES_SOURCE_NAME,
      };
      if (q.before && !isBefore(e, q.before)) continue;
      events.push(e);
    }
    return { events: events.sort(compareNewestFirst).slice(0, q.limit) };
  },
});
