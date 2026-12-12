// engine.unreachable (spec 085 D2): a context engine whose last searches all failed. One item per
// engine, This week. It has no state of its own: it is collected from the engine's derived state,
// so it closes when a search answers (the engine is then no longer returned). Evidence holds the
// decorator's short error code and times only: never a URL, token, header or message.
import { fingerprintOf, type InboxItem } from "../../../domain/inbox.js";
import type { InboxKind } from "../types.js";

export const ENGINE_UNREACHABLE_NOTE = "Answers go on without it and say so on their Sources line.";

export const engineUnreachable: InboxKind = {
  id: "engine.unreachable",
  group: "this-week",
  async collect({ engines }) {
    if (!engines) return [];
    return engines.map((e): InboxItem => {
      const since = new Date(e.since);
      const address = `/estate/engines/${encodeURIComponent(e.name)}`;
      const answered = e.lastAnsweredAt
        ? `Last answered ${e.lastAnsweredAt}`
        : "Not answered since infra-plane started recording";
      const row = (fact: string) => ({ fact, source: "engine calls", at: since, stale: false });
      return {
        id: `engine.unreachable:${e.name}`,
        kind: "engine.unreachable",
        group: "this-week",
        pill: { family: "Engine", state: "unreachable" },
        title: `${e.name} is not answering`,
        entity: { kind: "engine", id: e.name, name: e.name, href: address },
        since,
        sinceWord: "failing",
        deadline: null,
        rankReason: `This week: the last ${e.failuresInRow} searches of ${e.name} failed, and none has answered since.`,
        fingerprint: fingerprintOf([e.name]),
        action: { label: "Open the engine", href: address },
        secondary: null,
        evidence: [
          row(`First failed search at ${e.since}`),
          row(
            `${e.failuresInRow} failed ${e.failuresInRow === 1 ? "search" : "searches"} in a row`,
          ),
          row(`Error code: ${e.error}`),
          row(answered),
          row(ENGINE_UNREACHABLE_NOTE),
        ],
        report: { label: "Context engines", href: "/estate/engines" },
        note: null,
      };
    });
  },
};
