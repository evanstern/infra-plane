// Stub proxy-routes and dns-records ports for core tests (the core never imports an adapter).
import {
  type ChangeResult,
  type DnsChange,
  type DnsRecord,
  type DnsRecordsPort,
  dnsKey,
  NetworkError,
  type NetworkErrorWord,
  type ProxyRoutesPort,
  type ResolvedRoute,
  type RouteChange,
} from "../../src/index.js";

export interface StubProxy extends ProxyRoutesPort {
  readonly files: Map<string, string>;
  failList: NetworkErrorWord | null;
  /** Called by apply before it writes; lets a test change the live state mid-flight. */
  onApply: (() => void) | null;
  /** Items that report this word instead of being written. */
  failItems: Map<string, NetworkErrorWord>;
  /** When true, apply reports ok but writes nothing (so the read-back differs). */
  dropWrites: boolean;
  applied: RouteChange[][];
}

export const stubProxy = (id = "edge", live: Record<string, string> = {}): StubProxy => {
  const files = new Map(Object.entries(live));
  const p: StubProxy = {
    files,
    failList: null,
    onApply: null,
    failItems: new Map(),
    dropWrites: false,
    applied: [],
    describe: () => ({ id, adapter: "stub" }),
    render: (rs: readonly ResolvedRoute[]) =>
      rs.map((r) => ({
        name: r.name,
        file: `ip-${r.name}.yml`,
        content: `# managed\nroute: ${r.name}\nhosts: ${r.hosts.join(",")}\ntarget: ${r.target}\n`,
      })),
    async listLive() {
      if (p.failList) throw new NetworkError(p.failList, "stub read failed");
      return [...files.entries()]
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([name, content]) => ({ name, file: `ip-${name}.yml`, content }));
    },
    async apply(changes) {
      p.applied.push([...changes]);
      p.onApply?.();
      const out: ChangeResult[] = [];
      for (const c of changes) {
        const w = p.failItems.get(c.name);
        if (w) {
          out.push({ item: c.name, op: c.op, ok: false, errorWord: w });
          continue;
        }
        if (!p.dropWrites) {
          if (c.op === "remove") files.delete(c.name);
          else files.set(c.name, c.content ?? "");
        }
        out.push({ item: c.name, op: c.op, ok: true, errorWord: null });
      }
      return out;
    },
  };
  return p;
};

export interface StubDns extends DnsRecordsPort {
  readonly zone: Map<string, DnsRecord>;
  failList: NetworkErrorWord | null;
  applied: DnsChange[][];
}

export const stubDns = (id = "lan", records: readonly DnsRecord[] = []): StubDns => {
  const zone = new Map(records.map((r) => [dnsKey(r), r]));
  const d: StubDns = {
    zone,
    failList: null,
    applied: [],
    describe: () => ({ id, adapter: "stub" }),
    async listLive() {
      if (d.failList) throw new NetworkError(d.failList, "stub read failed");
      return [...zone.values()].sort((a, b) => (dnsKey(a) < dnsKey(b) ? -1 : 1));
    },
    async apply(changes) {
      d.applied.push([...changes]);
      return changes.map((c) => {
        if (c.op === "remove") zone.delete(dnsKey(c));
        else zone.set(dnsKey(c), { name: c.name, type: c.type, value: c.value ?? "" });
        return { item: dnsKey(c), op: c.op, ok: true, errorWord: null };
      });
    },
  };
  return d;
};
