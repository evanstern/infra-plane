// In-test ContextSourcePort. Core tests cannot import the source-fake package.

import type {
  ContextSourcePort,
  CurrentVersion,
  SourceHit,
  SourceItem,
} from "../../src/ports/context-source.js";
import { PortError } from "../../src/ports/errors.js";

export interface StubItem {
  readonly id: string;
  readonly title?: string;
  readonly content: string;
  readonly version?: string;
}

export interface StubSource extends ContextSourcePort {
  readonly calls: { search: number; fetch: number };
  /** Delay before every search and fetch, in ms. */
  delayMs: number;
  down: boolean;
  /** Error code a downed source throws. Default "Unreachable". */
  downCode: "Unreachable" | "Forbidden";
}

const wordsOf = (s: string): Set<string> => new Set(s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);

export const createStubSource = (opts: {
  name: string;
  kind?: "document" | "live";
  items: readonly StubItem[];
  /** Hit ids in rank order. Default: items sharing a word with the query, in input order. */
  hitIds?: readonly string[];
  /** Marks the source personal (spec 071): searched only when the operator opts in. */
  personal?: boolean;
  /** Marks the source opt-in (spec 179): agents and schedules must name it. */
  optIn?: boolean;
}): StubSource => {
  const kind = opts.kind ?? "document";
  const calls = { search: 0, fetch: 0 };
  const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms).unref());
  const self: StubSource = {
    name: opts.name,
    calls,
    delayMs: 0,
    down: false,
    downCode: "Unreachable",
    capabilities: () => ({
      currentVersion: true,
      versionBasis: kind === "live" ? "live" : "exact",
      kind,
      ...(opts.personal ? { personal: true } : {}),
      ...(opts.optIn ? { optIn: true } : {}),
    }),
    async search(query): Promise<SourceHit[]> {
      calls.search++;
      if (self.down) throw new PortError(self.downCode, "down");
      if (self.delayMs > 0) await wait(self.delayMs);
      const q = wordsOf(query);
      const ids =
        opts.hitIds ??
        opts.items
          .filter((i) => [...wordsOf(`${i.title ?? ""} ${i.content}`)].some((w) => q.has(w)))
          .map((i) => i.id);
      return ids.map((id, i) => ({
        id,
        title: opts.items.find((x) => x.id === id)?.title ?? id,
        snippet: null,
        rank: i + 1,
      }));
    },
    async fetch(id): Promise<SourceItem | null> {
      calls.fetch++;
      if (self.down) throw new PortError(self.downCode, "down");
      if (self.delayMs > 0) await wait(self.delayMs);
      const i = opts.items.find((x) => x.id === id);
      if (!i) return null;
      return {
        id: i.id,
        title: i.title ?? i.id,
        content: i.content,
        ref: {
          locator: `stub:${opts.name}/${i.id}`,
          version: kind === "live" ? "2026-01-01T00:00:00.000Z" : (i.version ?? "v1"),
          url: `https://example.internal/${opts.name}/${i.id}`,
        },
        updatedAt: new Date("2026-01-01T00:00:00Z"),
        kind,
      };
    },
    async currentVersion(ref): Promise<CurrentVersion> {
      return { known: true, version: ref.version };
    },
  };
  return self;
};
