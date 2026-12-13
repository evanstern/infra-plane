// A fake Pi-hole v6 server on 127.0.0.1: session auth by password and the DHCP lease list.
import { createServer, type IncomingMessage, type Server } from "node:http";

export interface FakePiholeLeases {
  readonly url: string;
  /** Requests as `<method> <path>` with the sid they carried. */
  readonly requests: {
    readonly line: string;
    readonly sid: string | null;
    readonly body: string;
  }[];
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

export const startFakePiholeLeases = async (
  password: string,
  leases: readonly Record<string, unknown>[],
  sid = "sid-test-1",
): Promise<FakePiholeLeases> => {
  const requests: FakePiholeLeases["requests"] = [];
  const server: Server = createServer(async (req, res) => {
    const body = await read(req);
    const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
    const method = req.method ?? "GET";
    const got = (req.headers["x-ftl-sid"] as string | undefined) ?? null;
    requests.push({ line: `${method} ${path}`, sid: got, body });
    const send = (status: number, json?: unknown) => {
      res.statusCode = status;
      res.setHeader("content-type", "application/json");
      res.end(json === undefined ? "" : JSON.stringify(json));
    };
    if (path === "/api/auth" && method === "POST") {
      const ok = (JSON.parse(body || "{}") as { password?: string }).password === password;
      return ok
        ? send(200, { session: { valid: true, sid, validity: 300 } })
        : send(401, { session: { valid: false } });
    }
    if (got !== sid) return send(401, { error: { key: "unauthorized" } });
    if (path === "/api/auth" && method === "DELETE") return send(204);
    if (path === "/api/dhcp/leases" && method === "GET") return send(200, { leases });
    return send(404, {});
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    close: () => new Promise<void>((r) => server.close(() => r())),
  };
};
