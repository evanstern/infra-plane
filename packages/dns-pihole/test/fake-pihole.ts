// A fake Pi-hole v6 HTTP server on 127.0.0.1 for tests: session auth by password, hosts and CNAME
// endpoints, the sid header checked on every call. It records each request so tests can prove what
// was sent and where the password went.
import { createServer, type IncomingMessage, type Server } from "node:http";

export interface RecordedRequest {
  readonly method: string;
  readonly path: string;
  readonly sid: string | null;
  readonly body: string;
}

export interface FakePihole {
  readonly url: string;
  readonly hosts: string[];
  readonly cnames: string[];
  readonly requests: RecordedRequest[];
  /** Paths (method + path prefix) to answer with this status instead. */
  readonly failures: Map<string, number>;
  /** Makes /api/auth answer with this body text instead of JSON. */
  garbage: boolean;
  close(): Promise<void>;
}

const read = (req: IncomingMessage): Promise<string> =>
  new Promise((resolve) => {
    let data = "";
    req.on("data", (c: Buffer) => {
      data += c.toString("utf8");
    });
    req.on("end", () => resolve(data));
  });

export const startFakePihole = async (
  password: string,
  sid = "sid-test-1",
): Promise<FakePihole> => {
  const state = {
    hosts: [] as string[],
    cnames: [] as string[],
    requests: [] as RecordedRequest[],
    failures: new Map<string, number>(),
    garbage: false,
  };
  const server: Server = createServer(async (req, res) => {
    const body = await read(req);
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const path = url.pathname;
    const method = req.method ?? "GET";
    const got = (req.headers["x-ftl-sid"] as string | undefined) ?? null;
    state.requests.push({ method, path, sid: got, body });
    const send = (status: number, json?: unknown) => {
      res.statusCode = status;
      res.setHeader("content-type", "application/json");
      res.end(json === undefined ? "" : JSON.stringify(json));
    };
    for (const [k, status] of state.failures) {
      const [m, p] = k.split(" ");
      if (m === method && path.startsWith(p ?? "")) return send(status, { error: { key: "x" } });
    }
    if (path === "/api/auth" && method === "POST") {
      if (state.garbage) {
        res.statusCode = 200;
        return res.end("<html>not json</html>");
      }
      const ok = (JSON.parse(body || "{}") as { password?: string }).password === password;
      return ok
        ? send(200, { session: { valid: true, sid, validity: 300 } })
        : send(401, { session: { valid: false } });
    }
    if (got !== sid) return send(401, { error: { key: "unauthorized" } });
    if (path === "/api/auth" && method === "DELETE") return send(204);
    const m = /^\/api\/config\/dns\/(hosts|cnameRecords)(?:\/(.+))?$/.exec(path);
    if (!m) return send(404, {});
    const list = m[1] === "hosts" ? state.hosts : state.cnames;
    const key = m[1] === "hosts" ? "hosts" : "cnameRecords";
    const entry = m[2] ? decodeURIComponent(m[2]) : null;
    if (method === "GET" && entry === null) return send(200, { config: { dns: { [key]: list } } });
    if (method === "PUT" && entry !== null) {
      if (list.includes(entry)) return send(400, { error: { key: "bad_request" } });
      list.push(entry);
      return send(201, {});
    }
    if (method === "DELETE" && entry !== null) {
      const i = list.indexOf(entry);
      if (i < 0) return send(404, {});
      list.splice(i, 1);
      return send(204);
    }
    return send(404, {});
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as { port: number }).port;
  return {
    url: `http://127.0.0.1:${port}`,
    hosts: state.hosts,
    cnames: state.cnames,
    requests: state.requests,
    failures: state.failures,
    get garbage() {
      return state.garbage;
    },
    set garbage(v: boolean) {
      state.garbage = v;
    },
    close: () => new Promise<void>((r) => server.close(() => r())),
  };
};
