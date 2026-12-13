// The fake proxy-routes adapter (ADR-0062, spec 074): an in-memory managed directory. It renders a
// route to a short YAML-like text, lists the files it holds, and applies changes with the same
// rules the real adapter keeps (an add over a live item, or a change or remove of a missing one, is
// a conflict). Foreign items can be planted to prove they are never listed or touched.
import {
  type ChangeResult,
  NetworkError,
  type NetworkErrorWord,
  type ProxyDescription,
  type ProxyRoutesPort,
  type ResolvedRoute,
  type RouteChange,
  type RouteFile,
} from "@infra-plane/core";

export const FAKE_PREFIX = "fake-";
export const FAKE_HEADER = "# managed by infra-plane (fake)";

export interface FakeProxyOptions {
  /** Clock for deadline checks; defaults to wall time at the composition root. */
  readonly clock?: () => Date;
  readonly id: string;
  /** Items live at the start, by route name and content. */
  readonly live?: readonly { readonly name: string; readonly content: string }[];
}

export interface FakeProxy extends ProxyRoutesPort {
  /** Plants a file the adapter does not own (never listed, never removed). */
  addForeign(file: string, content: string): void;
  foreign(): ReadonlyMap<string, string>;
  /** Makes the next `listLive` (or every one, with `sticky`) throw this word. */
  failReads(word: NetworkErrorWord, sticky?: boolean): void;
  /** Makes the next apply of this route name report this word for that item. */
  failItem(name: string, word: NetworkErrorWord): void;
  /** How many `apply` calls were made, for tests. */
  applyCalls(): number;
}

const q = (s: string): string => JSON.stringify(s);

export const fakeFileName = (name: string): string => `${FAKE_PREFIX}${name}.yml`;

export const renderFakeRoute = (r: ResolvedRoute): RouteFile => {
  const lines = [
    FAKE_HEADER,
    `route: ${q(r.name)}`,
    `hosts: [${r.hosts.map(q).join(", ")}]`,
    `path: ${r.path === null ? "null" : q(r.path)}`,
    `target: ${q(r.target)}`,
    `entryPoints: [${r.entryPoints.map(q).join(", ")}]`,
    `middlewares: [${r.middlewares.map(q).join(", ")}]`,
    `tls: ${typeof r.tls === "string" ? q(r.tls) : String(r.tls)}`,
  ];
  return { name: r.name, file: fakeFileName(r.name), content: `${lines.join("\n")}\n` };
};

export const createFakeProxy = (opts: FakeProxyOptions): FakeProxy => {
  const clock = opts.clock ?? (() => new Date());
  const files = new Map<string, string>();
  const foreign = new Map<string, string>();
  for (const l of opts.live ?? []) files.set(l.name, l.content);
  let readFail: { word: NetworkErrorWord; sticky: boolean } | null = null;
  const itemFail = new Map<string, NetworkErrorWord>();
  let calls = 0;

  const guard = (deadline: Date): void => {
    if (deadline.getTime() <= clock().getTime()) {
      throw new NetworkError("timeout", "the deadline had already passed");
    }
  };

  return {
    describe: (): ProxyDescription => ({ id: opts.id, adapter: "fake" }),
    render: (routes) => routes.map(renderFakeRoute),
    async listLive(deadline) {
      guard(deadline);
      if (readFail) {
        const f = readFail;
        if (!f.sticky) readFail = null;
        throw new NetworkError(f.word, "the fake proxy was told to fail");
      }
      return [...files.entries()]
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([name, content]) => ({ name, file: fakeFileName(name), content }));
    },
    async apply(changes: readonly RouteChange[], deadline) {
      guard(deadline);
      calls++;
      const out: ChangeResult[] = [];
      for (const c of changes) {
        const forced = itemFail.get(c.name);
        if (forced) {
          itemFail.delete(c.name);
          out.push({ item: c.name, op: c.op, ok: false, errorWord: forced });
          continue;
        }
        const exists = files.has(c.name);
        if ((c.op === "add" && exists) || (c.op !== "add" && !exists)) {
          out.push({ item: c.name, op: c.op, ok: false, errorWord: "conflict" });
          continue;
        }
        if (c.op === "remove") files.delete(c.name);
        else files.set(c.name, c.content ?? "");
        out.push({ item: c.name, op: c.op, ok: true, errorWord: null });
      }
      return out;
    },
    addForeign: (file, content) => void foreign.set(file, content),
    foreign: () => foreign,
    failReads: (word, sticky = false) => {
      readFail = { word, sticky };
    },
    failItem: (name, word) => void itemFail.set(name, word),
    applyCalls: () => calls,
  };
};
