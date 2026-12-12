// A fixture Docker Engine API behind a read-limited relay. See README.md in this directory.
import { createServer as createHttpServer, type IncomingMessage, type Server } from "node:http";
import { createServer as createHttpsServer } from "node:https";

export const FIXTURE_TOKEN = "fixture-relay-token-do-not-leak";

const hex = (seed: string) => seed.repeat(64 / seed.length).slice(0, 64);
export const IDS = {
  web: hex("1a2b3c4d"),
  worker: hex("5e6f7a8b"),
  loose: hex("9c0d1e2f"),
  tty: hex("3a4b5c6d"),
} as const;

interface FxLine {
  at: Date;
  stream: 1 | 2;
  text: string;
}
interface FxContainer {
  id: string;
  name: string;
  image: string;
  imageId: string;
  labels: Record<string, string>;
  state: string;
  health: string | null;
  startedAt: string;
  restartCount: number;
  tty: boolean;
  /** HostConfig.LogConfig as the engine reports it; absent leaves HostConfig out entirely. */
  logConfig?: { Type: string; Config: Record<string, string> };
  mounts: { Type: string; Name?: string; Source: string; Destination: string }[];
  networks: Record<string, string>;
  lines: FxLine[];
}

const T0 = Date.parse("2026-12-11T09:55:00.000Z");
export const WEB_LOG_TEXTS = ["booting", "listening on :8080", "request ok", "request ok again"];

const seedContainers = (): FxContainer[] => [
  {
    id: IDS.web,
    name: "shop-web-1",
    image: "registry.example.internal/shop/web:4.2.0",
    imageId: "sha256:aaaa1111aaaa1111aaaa1111aaaa1111aaaa1111aaaa1111aaaa1111aaaa1111",
    labels: { "com.docker.compose.project": "shop", "com.docker.compose.service": "web" },
    state: "running",
    health: "healthy",
    startedAt: "2026-12-10T08:00:00.123456789Z",
    restartCount: 1,
    tty: false,
    logConfig: { Type: "json-file", Config: { "max-size": "10m", "max-file": "3" } },
    mounts: [
      {
        Type: "volume",
        Name: "shop_db",
        Source: "/var/lib/docker/volumes/shop_db/_data",
        Destination: "/var/lib/shop",
      },
      { Type: "bind", Source: "/srv/example", Destination: "/config" },
    ],
    networks: { shop_default: "net-shop-0001" },
    lines: WEB_LOG_TEXTS.map((text, i) => ({
      at: new Date(T0 + i * 60_000),
      stream: i === 3 ? 2 : 1,
      text,
    })),
  },
  {
    id: IDS.worker,
    name: "shop-worker-1",
    image: "registry.example.internal/shop/worker:4.2.0",
    imageId: "sha256:bbbb2222bbbb2222bbbb2222bbbb2222bbbb2222bbbb2222bbbb2222bbbb2222",
    labels: { "com.docker.compose.project": "shop", "com.docker.compose.service": "worker" },
    state: "exited",
    health: null,
    startedAt: "0001-01-01T00:00:00Z",
    restartCount: 0,
    tty: false,
    logConfig: { Type: "json-file", Config: {} },
    mounts: [],
    networks: { shop_default: "net-shop-0001" },
    lines: [{ at: new Date(T0), stream: 1, text: "worker started" }],
  },
  {
    id: IDS.loose,
    name: "scratch-tool",
    image: "registry.example.internal/tools/scratch:latest",
    imageId: "sha256:cccc3333cccc3333cccc3333cccc3333cccc3333cccc3333cccc3333cccc3333",
    labels: {},
    state: "running",
    health: null,
    startedAt: "2026-12-11T08:55:00Z",
    restartCount: 0,
    tty: false,
    logConfig: { Type: "syslog", Config: { "syslog-address": "udp://logs.example.internal:514" } },
    mounts: [],
    networks: { bridge: "net-bridge-0001" },
    lines: [],
  },
  {
    id: IDS.tty,
    name: "shell-1",
    image: "registry.example.internal/tools/shell:1",
    imageId: "sha256:dddd4444dddd4444dddd4444dddd4444dddd4444dddd4444dddd4444dddd4444",
    labels: { "com.docker.compose.project": "tools" },
    state: "running",
    health: null,
    startedAt: "2026-12-11T09:00:00Z",
    restartCount: 0,
    tty: true,
    mounts: [],
    networks: { tools_default: "net-tools-0001" },
    lines: [
      { at: new Date(T0), stream: 1, text: "tty line one" },
      { at: new Date(T0 + 60_000), stream: 1, text: "tty line two" },
    ],
  },
];

const frame = (stream: 1 | 2, payload: Buffer): Buffer => {
  const head = Buffer.alloc(8);
  head.writeUInt8(stream, 0);
  head.writeUInt32BE(payload.length, 4);
  return Buffer.concat([head, payload]);
};

export interface EngineFixture {
  readonly url: string;
  readonly requests: { method: string; path: string; auth: string | undefined }[];
  /** Appends a line to a container's log and sends it to followers. */
  emitLine(id: string, text: string, stream?: 1 | 2): void;
  /** How many follow connections are open for a container right now. */
  followerCount(id: string): number;
  /** Add a raw line (may be long or multi-line) as one frame. */
  addRawLog(id: string, text: string): void;
  /** Routes that answer 403, like a relay that does not allow them (match by path prefix). */
  forbid(...pathPrefixes: string[]): void;
  /** Every request answers this status with the relay's plain body. */
  failAll(status: number | null): void;
  close(): Promise<void>;
}

export interface EngineFixtureOptions {
  /** When set, requests must carry `Authorization: Bearer <token>`. */
  token?: string;
  tls?: { key: string; cert: string; ca: string };
}

export const startEngineFixture = async (
  opts: EngineFixtureOptions = {},
): Promise<EngineFixture> => {
  const containers = seedContainers();
  const requests: EngineFixture["requests"] = [];
  const followers: { id: string; write(line: FxLine): void }[] = [];
  let forbidden: string[] = [];
  let failAll: number | null = null;
  const sockets = new Set<import("node:net").Socket>();

  const find = (ref: string) => containers.find((c) => c.id === ref || c.id.startsWith(ref));
  const json = (res: import("node:http").ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
  };
  const text = (res: import("node:http").ServerResponse, status: number, body: string) => {
    res.writeHead(status, { "content-type": "text/plain" }).end(body);
  };
  const fmt = (c: FxContainer, l: FxLine): Buffer => {
    const line = Buffer.from(`${l.at.toISOString().replace("Z", "123456Z")} ${l.text}\n`);
    return c.tty ? line : frame(l.stream, line);
  };

  const listView = (c: FxContainer) => ({
    Id: c.id,
    Names: [`/${c.name}`],
    Image: c.image,
    ImageID: c.imageId,
    Command: "run",
    Created: 1_765_000_000,
    State: c.state,
    Status: c.state === "running" ? "Up 2 hours" : "Exited (0) 3 hours ago",
    Labels: c.labels,
    Mounts: c.mounts,
    NetworkSettings: {
      Networks: Object.fromEntries(
        Object.entries(c.networks).map(([n, id]) => [n, { NetworkID: id }]),
      ),
    },
  });
  const inspectView = (c: FxContainer) => ({
    Id: c.id,
    Created: "2026-12-01T08:00:00.000000000Z",
    Name: `/${c.name}`,
    RestartCount: c.restartCount,
    Image: c.imageId,
    State: {
      Status: c.state,
      Running: c.state === "running",
      Paused: c.state === "paused",
      Restarting: c.state === "restarting",
      StartedAt: c.startedAt,
      FinishedAt: "0001-01-01T00:00:00Z",
      ...(c.health ? { Health: { Status: c.health, FailingStreak: 0, Log: [] } } : {}),
    },
    Config: { Image: c.image, Labels: c.labels, Tty: c.tty },
    ...(c.logConfig ? { HostConfig: { LogConfig: c.logConfig } } : {}),
    Mounts: c.mounts,
    NetworkSettings: {
      Networks: Object.fromEntries(
        Object.entries(c.networks).map(([n, id]) => [n, { NetworkID: id }]),
      ),
    },
  });

  const handler = (req: IncomingMessage, res: import("node:http").ServerResponse) => {
    const url = new URL(req.url ?? "/", "http://fixture");
    const path = url.pathname;
    const method = req.method ?? "GET";
    requests.push({ method, path, auth: req.headers.authorization });
    if (opts.token && req.headers.authorization !== `Bearer ${opts.token}`) {
      return text(res, 401, "unauthorized");
    }
    if (failAll !== null) return text(res, failAll, "relay says no");
    const allowed =
      (method === "GET" &&
        (/^\/(_ping|version|volumes|networks)$/.test(path) ||
          path === "/containers/json" ||
          /^\/containers\/[^/]+\/(json|logs)$/.test(path))) ||
      (method === "POST" && /^\/containers\/[^/]+\/(restart|stop)$/.test(path));
    if (!allowed || forbidden.some((p) => path.startsWith(p))) return text(res, 403, "Forbidden");

    if (path === "/_ping") return text(res, 200, "OK");
    if (path === "/version")
      return json(res, 200, { Version: "27.3.1", ApiVersion: "1.47", Os: "linux" });
    if (path === "/containers/json") {
      const all = url.searchParams.get("all") === "1" || url.searchParams.get("all") === "true";
      return json(res, 200, containers.filter((c) => all || c.state === "running").map(listView));
    }
    if (path === "/volumes") {
      const names = new Set(
        containers.flatMap((c) => c.mounts.filter((m) => m.Type === "volume").map((m) => m.Name)),
      );
      return json(res, 200, {
        Volumes: [...names, "orphan_data"].map((Name) => ({
          Name,
          Driver: "local",
          Mountpoint: `/var/lib/docker/volumes/${Name}/_data`,
          Labels: {},
          Scope: "local",
        })),
        Warnings: null,
      });
    }
    if (path === "/networks") {
      return json(res, 200, [
        { Name: "bridge", Id: "net-bridge-0001", Driver: "bridge", Scope: "local" },
        { Name: "shop_default", Id: "net-shop-0001", Driver: "bridge", Scope: "local" },
        { Name: "tools_default", Id: "net-tools-0001", Driver: "bridge", Scope: "local" },
        { Name: "host", Id: "net-host-0001", Driver: "host", Scope: "local" },
      ]);
    }
    const m = /^\/containers\/([^/]+)\/(json|logs|restart|stop)$/.exec(path);
    const c = m ? find(decodeURIComponent(m[1] ?? "")) : undefined;
    if (!m || !c) return json(res, 404, { message: `No such container: ${m?.[1] ?? ""}` });
    const verb = m[2];
    if (verb === "json") return json(res, 200, inspectView(c));
    if (verb === "stop") {
      if (c.state !== "running") return res.writeHead(304).end();
      c.state = "exited";
      return res.writeHead(204).end();
    }
    if (verb === "restart") {
      c.state = "running";
      c.restartCount += 1;
      c.startedAt = new Date().toISOString();
      return res.writeHead(204).end();
    }
    // logs
    const tailParam = url.searchParams.get("tail");
    const tail =
      tailParam === null || tailParam === "all" ? Number.POSITIVE_INFINITY : Number(tailParam);
    const sinceParam = url.searchParams.get("since");
    const since = sinceParam === null ? 0 : Math.floor(Number(sinceParam)) * 1000;
    const wanted = c.lines.filter((l) => l.at.getTime() >= since);
    const initial = tail === 0 ? [] : wanted.slice(-tail);
    res.writeHead(200, {
      "content-type": c.tty
        ? "application/octet-stream"
        : "application/vnd.docker.multiplexed-stream",
    });
    res.flushHeaders();
    for (const l of initial) res.write(fmt(c, l));
    if (url.searchParams.get("follow") === "1") {
      const f = { id: c.id, write: (l: FxLine) => res.write(fmt(c, l)) };
      followers.push(f);
      res.on("close", () => {
        const i = followers.indexOf(f);
        if (i >= 0) followers.splice(i, 1);
      });
      return;
    }
    res.end();
  };

  const server: Server = opts.tls
    ? createHttpsServer(
        {
          key: opts.tls.key,
          cert: opts.tls.cert,
          ca: opts.tls.ca,
          requestCert: true,
          rejectUnauthorized: true,
        },
        handler,
      )
    : createHttpServer(handler);
  server.on("connection", (s) => {
    sockets.add(s);
    s.on("close", () => sockets.delete(s));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const addr = server.address();
  if (addr === null || typeof addr === "string") throw new Error("no port");

  return {
    url: `${opts.tls ? "https" : "http"}://127.0.0.1:${addr.port}`,
    requests,
    emitLine(id, textLine, stream = 1) {
      const c = find(id);
      if (!c) throw new Error(`no container ${id}`);
      const line: FxLine = { at: new Date(), stream, text: textLine };
      c.lines.push(line);
      for (const f of followers) if (f.id === c.id) f.write(line);
    },
    followerCount(id) {
      const c = find(id);
      if (!c) throw new Error(`no container ${id}`);
      return followers.filter((f) => f.id === c.id).length;
    },
    addRawLog(id, textLine) {
      const c = find(id);
      if (!c) throw new Error(`no container ${id}`);
      c.lines.push({ at: new Date(T0 + 10 * 60_000), stream: 1, text: textLine });
    },
    forbid(...prefixes) {
      forbidden = prefixes;
    },
    failAll(status) {
      failAll = status;
    },
    close: () =>
      new Promise<void>((r) => {
        for (const s of sockets) s.destroy();
        server.close(() => r());
      }),
  };
};
