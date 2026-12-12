// A fake OCI registry on a local port, for the adapter's tests: public repositories, repositories
// behind a bearer-token challenge (basic auth at the realm), paging by Link, a rate-limited one.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

export interface FakeRegistry {
  readonly host: string;
  /** Requests seen, as `METHOD path`. */
  readonly seen: string[];
  /** Authorization headers seen at the token realm. */
  readonly tokenAuth: (string | undefined)[];
  close(): Promise<void>;
}

export interface FakeRegistryOptions {
  /** Tags by repository name. */
  readonly repos: Readonly<Record<string, readonly string[]>>;
  /** Repositories that need a token, and the basic credentials the realm accepts. */
  readonly secured?: readonly string[];
  readonly basic?: { readonly user: string; readonly pass: string };
  /** Repositories answered 429. */
  readonly limited?: readonly string[];
  /** Page size for Link paging; 0 means no paging. */
  readonly pageSize?: number;
}

const TOKEN = "tok-example";

export const startFakeRegistry = async (o: FakeRegistryOptions): Promise<FakeRegistry> => {
  const seen: string[] = [];
  const tokenAuth: (string | undefined)[] = [];
  // biome-ignore lint/style/useConst: the handler reads `server` once a request arrives
  let server: Server;
  const handler = (req: IncomingMessage, res: ServerResponse): void => {
    const url = new URL(req.url ?? "/", "http://x");
    seen.push(`${req.method} ${url.pathname}${url.search}`);
    const port = (server.address() as AddressInfo).port;
    if (url.pathname === "/token") {
      tokenAuth.push(req.headers.authorization);
      const want = o.basic
        ? `Basic ${Buffer.from(`${o.basic.user}:${o.basic.pass}`).toString("base64")}`
        : null;
      if (want !== null && req.headers.authorization !== want) {
        res.writeHead(401).end();
        return;
      }
      res
        .writeHead(200, { "content-type": "application/json" })
        .end(JSON.stringify({ token: TOKEN }));
      return;
    }
    const m = /^\/v2\/(.+)\/tags\/list$/.exec(url.pathname);
    if (!m?.[1]) {
      res.writeHead(404).end();
      return;
    }
    const name = m[1];
    if (o.limited?.includes(name)) {
      res.writeHead(429, { "retry-after": "30" }).end();
      return;
    }
    if (o.secured?.includes(name) && req.headers.authorization !== `Bearer ${TOKEN}`) {
      res
        .writeHead(401, {
          "www-authenticate": `Bearer realm="http://127.0.0.1:${port}/token",service="registry.example.internal",scope="repository:${name}:pull"`,
        })
        .end();
      return;
    }
    const tags = o.repos[name];
    if (!tags) {
      res.writeHead(404).end();
      return;
    }
    const size = o.pageSize ?? 0;
    const last = url.searchParams.get("last");
    let slice = [...tags];
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (size > 0) {
      const start = last === null ? 0 : tags.indexOf(last) + 1;
      slice = tags.slice(start, start + size);
      if (start + size < tags.length) {
        headers.link = `</v2/${name}/tags/list?last=${encodeURIComponent(slice[slice.length - 1] ?? "")}&n=${size}>; rel="next"`;
      }
    }
    res.writeHead(200, headers).end(JSON.stringify({ name, tags: slice }));
  };
  server = createServer(handler);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as AddressInfo).port;
  return {
    host: `127.0.0.1:${port}`,
    seen,
    tokenAuth,
    close: () => new Promise<void>((r) => server.close(() => r())),
  };
};
