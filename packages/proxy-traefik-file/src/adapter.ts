// The traefik-file adapter (ADR-0062, spec 074): one dynamic-configuration YAML file per route in a
// managed directory that Traefik's file provider watches. It lists only files that carry its name
// prefix and its header comment, overwrites or deletes only those, and refuses to touch a file with
// the prefix that lacks the header (the operator's own file). The directory is reached through an
// injected transport (local, or ssh in host-ssh), so this package imports the core port and
// nothing else.
import {
  type ChangeResult,
  isManagedName,
  isNetworkError,
  type ManagedDirTransport,
  NetworkError,
  type NetworkErrorWord,
  type ProxyRoutesPort,
  type RouteChange,
  type RouteFile,
} from "@infra-plane/core";
import { fileNameOf, HEADER, renderRoute } from "./render.js";

export interface TraefikFileOptions {
  readonly id: string;
  readonly transport: ManagedDirTransport;
  /** The managed file name prefix; default `ip-`. */
  readonly prefix?: string;
}

export const createTraefikFileProxy = (opts: TraefikFileOptions): ProxyRoutesPort => {
  const prefix = opts.prefix ?? "ip-";
  const { transport } = opts;
  const nameOf = (file: string): string => file.slice(prefix.length, -".yml".length);
  const owned = (content: string): boolean => content.split("\n", 1)[0] === HEADER;

  const read = async (deadline: Date) => {
    const files = await transport.list(deadline);
    const mine: RouteFile[] = [];
    const foreign = new Set<string>();
    for (const f of files) {
      if (owned(f.content)) mine.push({ name: nameOf(f.name), file: f.name, content: f.content });
      else foreign.add(f.name);
    }
    return { mine, foreign };
  };

  const word = (e: unknown): NetworkErrorWord => (isNetworkError(e) ? e.word : "unreachable");

  return {
    describe: () => ({ id: opts.id, adapter: "traefik-file" }),

    render: (routes) =>
      routes.map((r) => ({
        name: r.name,
        file: fileNameOf(prefix, r.name),
        content: renderRoute(prefix, r),
      })),

    async listLive(deadline) {
      return (await read(deadline)).mine;
    },

    async apply(changes: readonly RouteChange[], deadline) {
      if (deadline.getTime() <= Date.now()) {
        throw new NetworkError("timeout", "the deadline had already passed");
      }
      const { mine, foreign } = await read(deadline);
      const have = new Map(mine.map((f) => [f.file, f]));
      const out: ChangeResult[] = [];
      for (const c of changes) {
        const res = (ok: boolean, errorWord: NetworkErrorWord | null): void => {
          out.push({ item: c.name, op: c.op, ok, errorWord });
        };
        const expected = fileNameOf(prefix, c.name);
        const wellFormed =
          c.file === expected &&
          isManagedName(c.file, prefix) &&
          (c.op === "remove" || (c.content !== null && owned(c.content)));
        if (!wellFormed) {
          res(false, "refused");
          continue;
        }
        const exists = have.has(c.file);
        if ((c.op === "add" && (exists || foreign.has(c.file))) || (c.op !== "add" && !exists)) {
          res(false, "conflict");
          continue;
        }
        try {
          if (c.op === "remove") await transport.remove(c.file, deadline);
          else await transport.write(c.file, c.content ?? "", deadline);
          res(true, null);
        } catch (e) {
          res(false, word(e));
        }
      }
      return out;
    },
  };
};
