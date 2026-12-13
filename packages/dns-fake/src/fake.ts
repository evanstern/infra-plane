// The fake dns-records adapter (ADR-0062, spec 074): an in-memory zone with the managed-set rule of
// the real adapter. A change or remove of a record outside the managed set (the names it was
// built with, plus the records it created) is a conflict unless the change adopts it.
import {
  type ChangeResult,
  type DnsChange,
  type DnsDescription,
  type DnsRecord,
  type DnsRecordsPort,
  dnsKey,
  NetworkError,
  type NetworkErrorWord,
} from "@infra-plane/core";

export interface FakeDnsOptions {
  /** Clock for deadline checks; defaults to wall time at the composition root. */
  readonly clock?: () => Date;
  readonly id: string;
  readonly records?: readonly DnsRecord[];
  /** Keys (`<name> <type>`) managed at the start, or a provider read at each apply. */
  readonly managed?: readonly string[] | (() => readonly string[]);
}

export interface FakeDns extends DnsRecordsPort {
  failReads(word: NetworkErrorWord, sticky?: boolean): void;
  failItem(key: string, word: NetworkErrorWord): void;
  applyCalls(): number;
}

export const createFakeDns = (opts: FakeDnsOptions): FakeDns => {
  const clock = opts.clock ?? (() => new Date());
  const zone = new Map<string, DnsRecord>();
  for (const r of opts.records ?? []) zone.set(dnsKey(r), r);
  const created = new Set<string>();
  const managedNow = (): Set<string> => {
    const m = opts.managed;
    return new Set([...(typeof m === "function" ? m() : (m ?? [])), ...created]);
  };
  let readFail: { word: NetworkErrorWord; sticky: boolean } | null = null;
  const itemFail = new Map<string, NetworkErrorWord>();
  let calls = 0;
  const guard = (deadline: Date): void => {
    if (deadline.getTime() <= clock().getTime()) {
      throw new NetworkError("timeout", "the deadline had already passed");
    }
  };
  return {
    describe: (): DnsDescription => ({ id: opts.id, adapter: "fake" }),
    async listLive(deadline) {
      guard(deadline);
      if (readFail) {
        const f = readFail;
        if (!f.sticky) readFail = null;
        throw new NetworkError(f.word, "the fake DNS server was told to fail");
      }
      return [...zone.values()].sort((a, b) => {
        const ka = dnsKey(a);
        const kb = dnsKey(b);
        return ka < kb ? -1 : ka > kb ? 1 : 0;
      });
    },
    async apply(changes: readonly DnsChange[], deadline) {
      guard(deadline);
      calls++;
      const out: ChangeResult[] = [];
      for (const c of changes) {
        const key = dnsKey(c);
        const item = key;
        const res = (ok: boolean, errorWord: NetworkErrorWord | null): void => {
          out.push({ item, op: c.op, ok, errorWord });
        };
        const forced = itemFail.get(key);
        if (forced) {
          itemFail.delete(key);
          res(false, forced);
          continue;
        }
        const live = zone.get(key);
        if (c.op === "add") {
          if (live) res(false, "conflict");
          else {
            zone.set(key, { name: c.name, type: c.type, value: c.value ?? "" });
            created.add(key);
            res(true, null);
          }
          continue;
        }
        if (!live || live.value !== c.previous) {
          res(false, "conflict");
          continue;
        }
        const allowed = managedNow().has(key) || (c.op === "change" && c.adopt);
        if (!allowed) {
          res(false, "conflict");
          continue;
        }
        if (c.op === "remove") {
          zone.delete(key);
          created.delete(key);
        } else {
          zone.set(key, { name: c.name, type: c.type, value: c.value ?? "" });
          if (c.adopt) created.add(key);
        }
        res(true, null);
      }
      return out;
    },
    failReads: (word, sticky = false) => {
      readFail = { word, sticky };
    },
    failItem: (key, word) => void itemFail.set(key, word),
    applyCalls: () => calls,
  };
};
