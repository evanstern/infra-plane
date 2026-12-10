import {
  type ContextSourcePort,
  type CurrentVersion,
  PortError,
  type SourceCapabilities,
  type SourceHit,
  type SourceItem,
  type SourceRef,
} from "@infra-plane/core";

export interface FakeItemSeed {
  readonly id: string;
  readonly title: string;
  readonly content: string;
  readonly locator?: string;
  readonly url?: string | null;
  /** Starts at "v1". */
  readonly version?: string;
  readonly updatedAt?: Date;
  /** Words that make this item a hit. Default: every word of title and content. */
  readonly hitWords?: readonly string[];
}

export interface FakeSourceOptions {
  readonly name: string;
  readonly kind?: "document" | "live";
  readonly items?: readonly FakeItemSeed[];
  /** Default true. False: currentVersion always answers unsupported. */
  readonly currentVersion?: boolean;
  readonly versionBasis?: SourceCapabilities["versionBasis"];
  readonly clock?: () => Date;
}

export interface FakeSource extends ContextSourcePort {
  /** Control surface, used by tests and the control port. */
  bumpVersion(id: string, content?: string): void;
  removeItem(id: string): void;
  /** true: every call hangs past any deadline (the caller abandons it). A number sets the delay. */
  setSlow(slow: boolean | number): void;
  /** true: every call throws Unreachable. */
  setDown(down: boolean): void;
  readonly calls: { search: number; fetch: number; currentVersion: number };
}

interface Stored {
  id: string;
  title: string;
  content: string;
  locator: string;
  url: string | null;
  version: string;
  updatedAt: Date;
  words: Set<string> | null;
}

const wordsOf = (s: string): string[] => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

export const createFakeSource = (options: FakeSourceOptions): FakeSource => {
  const clock = options.clock ?? (() => new Date());
  const kind = options.kind ?? "document";
  const supportsVersion = options.currentVersion ?? true;
  const items = new Map<string, Stored>();
  for (const s of options.items ?? []) {
    items.set(s.id, {
      id: s.id,
      title: s.title,
      content: s.content,
      locator: s.locator ?? `fake:${options.name}/${s.id}`,
      url: s.url === undefined ? `https://example.internal/${options.name}/${s.id}` : s.url,
      version: s.version ?? "v1",
      updatedAt: s.updatedAt ?? new Date("2026-01-01T00:00:00Z"),
      words: s.hitWords ? new Set(s.hitWords.map((w) => w.toLowerCase())) : null,
    });
  }
  let slowMs: number | null = null;
  let isDown = false;
  const calls = { search: 0, fetch: 0, currentVersion: 0 };

  const gate = async (): Promise<void> => {
    if (isDown) throw new PortError("Unreachable", `${options.name} is down`);
    if (slowMs !== null) {
      await new Promise<void>((r) => {
        const t = setTimeout(r, slowMs ?? 0);
        t.unref();
      });
    }
  };

  const capabilities: SourceCapabilities = {
    currentVersion: supportsVersion,
    versionBasis: options.versionBasis ?? (kind === "live" ? "live" : "exact"),
    kind,
  };

  const toItem = (s: Stored): SourceItem => ({
    id: s.id,
    title: s.title,
    content: s.content,
    ref: {
      locator: s.locator,
      version: kind === "live" ? clock().toISOString() : s.version,
      url: s.url,
    },
    updatedAt: s.updatedAt,
    kind,
  });

  return {
    name: options.name,
    calls,
    capabilities: () => capabilities,
    async search(query, _deadline): Promise<SourceHit[]> {
      calls.search++;
      await gate();
      const q = new Set(wordsOf(query));
      const scored: { s: Stored; score: number }[] = [];
      for (const s of items.values()) {
        const pool = s.words ?? new Set(wordsOf(`${s.title} ${s.content}`));
        let score = 0;
        for (const w of q) if (pool.has(w)) score++;
        if (score > 0) scored.push({ s, score });
      }
      scored.sort((a, b) => b.score - a.score || a.s.id.localeCompare(b.s.id));
      return scored.map(({ s }, i) => ({
        id: s.id,
        title: s.title,
        snippet: s.content.slice(0, 120),
        rank: i + 1,
      }));
    },
    async fetch(id, _deadline) {
      calls.fetch++;
      await gate();
      const s = items.get(id);
      return s ? toItem(s) : null;
    },
    async currentVersion(ref: SourceRef, _deadline): Promise<CurrentVersion> {
      calls.currentVersion++;
      if (!supportsVersion) return { known: false, reason: "unsupported" };
      if (isDown) return { known: false, reason: "unreachable" };
      const s = [...items.values()].find((i) => i.locator === ref.locator);
      if (!s) return { known: false, reason: "gone" };
      return { known: true, version: kind === "live" ? ref.version : s.version };
    },
    bumpVersion(id, content) {
      const s = items.get(id);
      if (!s) throw new Error(`unknown item ${id}`);
      const n = Number(/^v(\d+)$/.exec(s.version)?.[1] ?? "1") + 1;
      s.version = `v${n}`;
      s.updatedAt = clock();
      if (content !== undefined) s.content = content;
    },
    removeItem(id) {
      items.delete(id);
    },
    setSlow(slow) {
      slowMs = slow === false ? null : slow === true ? 60_000 : slow;
    },
    setDown(down) {
      isDown = down;
    },
  };
};
