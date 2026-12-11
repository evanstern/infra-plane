// Live-state context source over the runtime inventory service (spec 044, US4; ADR-0015, ADR-0026).
// It imports the core only. Items are never stored and no host is contacted by a question: every
// read is the inventory service's last good state, and the version of an item is that state's
// read time, so a citation is "as of <time>" and a stale host is said to be stale in the text.
// One item per stack (workloads, volumes, networks), plus an inventory overview of all hosts.
import {
  type ContextSourcePort,
  type CurrentVersion,
  type RuntimeHostSnapshot,
  type RuntimeInventoryService,
  type RuntimeStackDetail,
  type SourceCapabilities,
  type SourceHit,
  type SourceItem,
  type SourceRef,
  type Workload,
} from "@infra-plane/core";

export interface RuntimeSourceOptions {
  /** Stable name shown to the operator. Default "runtime". */
  readonly name?: string;
  /** Base URL of this UI, for citation links. Null or absent: items carry no link. */
  readonly uiBaseUrl?: string | null;
  readonly clock?: () => Date;
}

const CAPABILITIES: SourceCapabilities = {
  currentVersion: true,
  versionBasis: "live",
  kind: "live",
};

/** Words that make the whole runtime inventory relevant. */
const INVENTORY_WORDS = new Set([
  "runtime",
  "docker",
  "container",
  "containers",
  "workload",
  "workloads",
  "stack",
  "stacks",
  "compose",
  "image",
  "images",
  "volume",
  "volumes",
  "network",
  "networks",
  "running",
  "stopped",
  "exited",
  "restarting",
  "unhealthy",
  "healthy",
  "health",
  "restarts",
]);
/** Words too generic to identify one named stack, workload or host. */
const GENERIC_NAME_WORDS = new Set(["stack", "stacks", "host", "hosts", "container", "workload"]);

const wordsOf = (s: string): string[] => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/** True when `name` appears in `text` as a whole word or word sequence. */
const mentions = (textWords: readonly string[], name: string): boolean => {
  const n = wordsOf(name);
  if (n.length === 0) return false;
  for (let i = 0; i + n.length <= textWords.length; i++) {
    if (n.every((w, j) => textWords[i + j] === w)) return true;
  }
  return false;
};

const nameScore = (queryWords: readonly string[], name: string): number => {
  let score = mentions(queryWords, name) ? 10 : 0;
  const set = new Set(queryWords);
  for (const w of wordsOf(name)) {
    if (w.length >= 2 && !GENERIC_NAME_WORDS.has(w) && set.has(w)) score++;
  }
  return score;
};

const fmtUptime = (startedAt: Date | null, now: Date): string => {
  if (startedAt === null) return "not reported";
  const sec = Math.max(0, Math.floor((now.getTime() - startedAt.getTime()) / 1000));
  const d = Math.floor(sec / 86_400);
  const h = Math.floor((sec % 86_400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${m}m` : `${m}m`;
};

/** One whole line per workload; chunking never splits a row. */
const workloadRow = (w: Workload): string =>
  [
    w.name,
    `id ${w.id}`,
    `image ${w.image?.ref ?? "not reported"}`,
    ...(w.image?.digest ? [`digest ${w.image.digest}`] : []),
    `state ${w.state}`,
    `health ${w.health ?? "not reported"}`,
    `restarts ${w.restartCount ?? "not reported"}`,
    `uptime ${fmtUptime(w.startedAt, w.observedAt)}`,
  ].join(" | ");

const readLine = (s: { reachable: boolean; readAt: Date | null; error: string | null }): string =>
  s.readAt === null
    ? "Read: never; the host has not answered yet"
    : s.reachable
      ? `Read: ${s.readAt.toISOString()}`
      : `Read: ${s.readAt.toISOString()} (last good read; the host is now unreachable${s.error ? `: ${s.error}` : ""})`;

const stackSheet = (d: RuntimeStackDetail): string => {
  const place = d.vmid === null ? "not placed on a VM" : `on VM ${d.vmid}`;
  const lines = [
    `Stack ${d.name} on runtime host ${d.host} (${place})`,
    readLine(d),
    `Workloads (${d.workloads.length}):`,
    ...d.workloads.map(workloadRow),
  ];
  if (d.volumes) {
    lines.push(
      `Volumes (${d.volumes.length}):`,
      ...d.volumes.map(
        (v) =>
          `${v.name} | driver ${v.driver ?? "not reported"} | mounted by ${
            v.mounts.map((m) => `${m.workloadId} at ${m.path}`).join(", ") || "nothing"
          }`,
      ),
    );
  }
  if (d.networks) {
    lines.push(
      `Networks (${d.networks.length}):`,
      ...d.networks.map(
        (n) =>
          `${n.name} | driver ${n.driver ?? "not reported"} | joined by ${n.workloadIds.join(", ") || "nothing"}`,
      ),
    );
  }
  if (!d.volumes || !d.networks) {
    lines.push(
      `Not reported by this host: ${[!d.volumes ? "volumes" : null, !d.networks ? "networks" : null].filter(Boolean).join(", ")}.`,
    );
  }
  return lines.join("\n");
};

const stackId = (host: string, stack: string): string =>
  `stack/${encodeURIComponent(host)}/${encodeURIComponent(stack)}`;
const locatorOf = (id: string): string => `live:${id}`;

export const createRuntimeSource = (
  inventory: RuntimeInventoryService,
  options: RuntimeSourceOptions = {},
): ContextSourcePort => {
  const clock = options.clock ?? (() => new Date());
  const base = options.uiBaseUrl ? options.uiBaseUrl.replace(/\/+$/, "") : null;

  const urlFor = (id: string): string | null => {
    if (!base) return null;
    const m = /^stack\/([^/]+)\/([^/]+)$/.exec(id);
    return m
      ? `${base}/estate/stacks/${encodeURIComponent(`${decodeURIComponent(m[1] as string)}/${decodeURIComponent(m[2] as string)}`)}`
      : `${base}/`;
  };

  /** An item is "as of" the host's last good read; the overview as of the oldest one. */
  const item = (id: string, title: string, content: string, readAt: Date | null): SourceItem => {
    const at = readAt ?? clock();
    return {
      id,
      title,
      content,
      ref: { locator: locatorOf(id), version: at.toISOString(), url: urlFor(id) },
      updatedAt: at,
      kind: "live",
    };
  };

  const read = (hosts: readonly RuntimeHostSnapshot[]) =>
    hosts.flatMap((h) => h.stacks.map((s) => ({ host: h, stack: s, id: stackId(h.name, s.name) })));

  const inventoryItem = (hosts: readonly RuntimeHostSnapshot[]): SourceItem => {
    const lines = [
      `Runtime inventory: ${hosts.length} hosts`,
      ...hosts.flatMap((h) => [
        `host ${h.name} | kind ${h.kind} | ${h.vmid === null ? "not placed on a VM" : `VM ${h.vmid}`} | ${h.reachable ? "reachable" : "unreachable"} | ${readLine(h)}`,
        ...h.stacks.map(
          (s) =>
            `stack ${s.name} on ${h.name} | workloads ${s.workloads} | running ${s.running} | not running ${s.notRunning} | unhealthy ${s.unhealthy}`,
        ),
      ]),
    ];
    const reads = hosts.map((h) => h.readAt).filter((d): d is Date => d !== null);
    const oldest = reads.length === 0 ? null : new Date(Math.min(...reads.map((d) => d.getTime())));
    return item("inventory", "Runtime inventory", lines.join("\n"), oldest);
  };

  const fetchStack = (host: string, stack: string): SourceItem | null => {
    const d = inventory.stack(host, stack);
    return d
      ? item(stackId(host, stack), `Stack ${stack} on ${host}`, stackSheet(d), d.readAt)
      : null;
  };

  return {
    name: options.name ?? "runtime",
    capabilities: () => CAPABILITIES,

    async search(query): Promise<SourceHit[]> {
      const q = wordsOf(query);
      const hosts = inventory.hosts();
      const hits: Omit<SourceHit, "rank">[] = [];
      if (hosts.length > 0 && q.some((w) => INVENTORY_WORDS.has(w))) {
        hits.push({
          id: "inventory",
          title: "Runtime inventory",
          snippet: `${hosts.length} hosts, ${read(hosts).length} stacks`,
        });
      }
      // A stack matches by its own name, by the host it runs on, or by a workload in it. A
      // whole-name mention beats partial word overlap.
      const scored = read(hosts).map(({ host, stack, id }) => {
        const detail = inventory.stack(host.name, stack.name);
        const workloadScore = Math.max(
          0,
          ...(detail?.workloads ?? []).map((w) =>
            Math.max(nameScore(q, w.name), mentions(q, w.id) ? 10 : 0),
          ),
        );
        const score = Math.max(nameScore(q, stack.name), workloadScore, nameScore(q, host.name));
        return { id, score, host, stack };
      });
      const matched = scored.filter((x) => x.score > 0);
      const strong = matched.some((x) => x.score >= 10)
        ? matched.filter((x) => x.score >= 10)
        : matched;
      strong.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
      for (const { id, host, stack } of strong) {
        hits.push({
          id,
          title: `Stack ${stack.name} on ${host.name}`,
          snippet: `${stack.workloads} workloads, ${stack.running} running`,
        });
      }
      return hits.map((h, i) => ({ ...h, rank: i + 1 }));
    },

    async fetch(id): Promise<SourceItem | null> {
      if (id === "inventory") {
        const hosts = inventory.hosts();
        return hosts.length === 0 ? null : inventoryItem(hosts);
      }
      const m = /^stack\/([^/]+)\/([^/]+)$/.exec(id);
      if (!m) return null;
      try {
        return fetchStack(decodeURIComponent(m[1] as string), decodeURIComponent(m[2] as string));
      } catch {
        return null;
      }
    },

    async currentVersion(ref: SourceRef): Promise<CurrentVersion> {
      // A live read is always current: its version is the read time, so it is never stale. The
      // only other answer is that the thing no longer exists.
      const id = ref.locator.replace(/^live:/, "");
      if (id === "inventory") return { known: true, version: ref.version };
      const m = /^stack\/([^/]+)\/([^/]+)$/.exec(id);
      if (!m) return { known: false, reason: "gone" };
      try {
        const found = inventory.stack(
          decodeURIComponent(m[1] as string),
          decodeURIComponent(m[2] as string),
        );
        return found ? { known: true, version: ref.version } : { known: false, reason: "gone" };
      } catch {
        return { known: false, reason: "unreachable" };
      }
    },
  };
};
