// Context source over the memory wiki (spec 179 D3, ADR-0134 decision 3; ADR-0015). It reads only
// accepted notes through `MemoryPort.search` and `get`; it never lists pending notes, so a note an
// operator has not accepted cannot reach a prompt. A note past its expiry is left out even before
// the daily expiry tick has moved it. Citations are `memory:<id>` at the note's version.
import type {
  ContextSourcePort,
  CurrentVersion,
  MemoryNote,
  MemoryPort,
  SourceCapabilities,
  SourceHit,
  SourceItem,
  SourceRef,
} from "@infra-plane/core";

export interface MemorySourceOptions {
  /** Stable name shown to the operator. Default "memory". */
  readonly name?: string;
  /** Base URL of this UI, for citation links to the Memory page. Null or absent: no link. */
  readonly uiBaseUrl?: string | null;
  /** Hits a search returns at most. Default 8. */
  readonly limit?: number;
  readonly clock?: () => Date;
}

const CAPABILITIES: SourceCapabilities = {
  currentVersion: true,
  versionBasis: "exact",
  kind: "document",
  // Q&A and the assistant read memory by default; agents and schedules name it (spec 179 D3).
  optIn: true,
};

const LOCATOR = /^memory:([0-9A-HJKMNP-TV-Z]{26})$/;

export const memoryLocator = (id: string): string => `memory:${id}`;

const SNIPPET_CHARS = 280;

export const createMemorySource = (
  port: Pick<MemoryPort, "search" | "get">,
  options: MemorySourceOptions = {},
): ContextSourcePort => {
  const clock = options.clock ?? (() => new Date());
  const limit = options.limit ?? 8;
  const base = options.uiBaseUrl ? options.uiBaseUrl.replace(/\/+$/, "") : null;

  const live = (n: MemoryNote | null): n is MemoryNote =>
    n !== null &&
    n.state === "accepted" &&
    (n.expiresAt === null || Date.parse(n.expiresAt) > clock().getTime());

  const refOf = (n: MemoryNote): SourceRef => ({
    locator: memoryLocator(n.id),
    version: String(n.version),
    url: base === null ? null : `${base}/memory?note=${encodeURIComponent(n.id)}`,
  });

  const contentOf = (n: MemoryNote): string =>
    [
      `Memory note: ${n.title}`,
      n.tags.length > 0 ? `Tags: ${n.tags.join(", ")}` : null,
      `Accepted by an operator${n.acceptedAt ? ` on ${n.acceptedAt.slice(0, 10)}` : ""}${n.expiresAt ? `; kept until ${n.expiresAt.slice(0, 10)}` : ""}.`,
      "",
      n.body,
    ]
      .filter((l): l is string => l !== null)
      .join("\n");

  return {
    name: options.name ?? "memory",
    capabilities: () => CAPABILITIES,

    async search(query): Promise<SourceHit[]> {
      const notes = (await port.search(query, limit)).filter(live);
      return notes.map((n, i) => ({
        id: n.id,
        title: n.title,
        snippet: n.body.length > SNIPPET_CHARS ? `${n.body.slice(0, SNIPPET_CHARS)}...` : n.body,
        rank: i + 1,
      }));
    },

    async fetch(id): Promise<SourceItem | null> {
      if (!LOCATOR.test(memoryLocator(id))) return null;
      const n = await port.get(id);
      if (!live(n)) return null;
      return {
        id: n.id,
        title: n.title,
        content: contentOf(n),
        ref: refOf(n),
        updatedAt: new Date(n.acceptedAt ?? n.createdAt),
        kind: "document",
      };
    },

    async currentVersion(ref): Promise<CurrentVersion> {
      const m = LOCATOR.exec(ref.locator);
      if (!m?.[1]) return { known: false, reason: "gone" };
      const n = await port.get(m[1]);
      return live(n)
        ? { known: true, version: String(n.version) }
        : { known: false, reason: "gone" };
    },
  };
};
