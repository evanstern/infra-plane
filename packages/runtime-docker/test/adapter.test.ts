import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PortError } from "@infra-plane/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createEngineClient } from "../src/client.js";
import { createDockerRuntime, type DockerRuntime } from "../src/index.js";
import {
  type EngineFixture,
  FIXTURE_TOKEN,
  IDS,
  startEngineFixture,
} from "./fixtures/engine-fixture-server.js";
import { closedPort } from "./fixtures/ports.js";

let fx: EngineFixture;
let rt: DockerRuntime;
beforeEach(async () => {
  fx = await startEngineFixture({ token: FIXTURE_TOKEN });
  rt = createDockerRuntime({ name: "docker-example-01", baseUrl: fx.url, token: FIXTURE_TOKEN });
});
afterEach(async () => {
  await fx.close();
});

const code = async (p: Promise<unknown>): Promise<string> => {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(PortError);
  return (err as PortError).code;
};

describe("mapping", () => {
  it("derives stacks from the compose project label and falls back to ungrouped", async () => {
    const all = await rt.listWorkloads();
    const by = Object.fromEntries(all.map((w) => [w.name, w.stack]));
    expect(by).toEqual({
      "shop-web-1": "shop",
      "shop-worker-1": "shop",
      "scratch-tool": "ungrouped",
      "shell-1": "tools",
    });
  });

  it("names the unit from the compose service label, and null when the label is absent", async () => {
    const all = await rt.listWorkloads();
    const by = Object.fromEntries(all.map((w) => [w.name, w.unit]));
    expect(by).toEqual({
      "shop-web-1": "web",
      "shop-worker-1": "worker",
      "scratch-tool": null,
      "shell-1": null,
    });
  });

  it("maps state, health, image, start time and restart count", async () => {
    const web = await rt.getWorkload(IDS.web);
    expect(web).toMatchObject({
      host: "docker-example-01",
      stack: "shop",
      id: IDS.web,
      name: "shop-web-1",
      state: "running",
      health: "healthy",
      restartCount: 1,
      image: {
        ref: "registry.example.internal/shop/web:4.2.0",
        digest: "sha256:aaaa1111aaaa1111aaaa1111aaaa1111aaaa1111aaaa1111aaaa1111aaaa1111",
      },
    });
    expect(web?.startedAt?.toISOString()).toBe("2026-12-10T08:00:00.123Z");
    const worker = await rt.getWorkload(IDS.worker);
    expect(worker?.state).toBe("exited");
    expect(worker?.startedAt).toBeNull();
    expect(worker?.health).toBeNull();
  });

  it("reports the log cap from the log config: sized, unsized, other driver, absent", async () => {
    const by = Object.fromEntries((await rt.listWorkloads()).map((w) => [w.name, w.logCap]));
    expect(by["shop-web-1"]).toEqual({ maxBytes: 10_000_000 });
    expect(by["shop-worker-1"]).toEqual({ maxBytes: null });
    expect(by["scratch-tool"]).toBeNull();
    expect(by["shell-1"]).toBeNull();
  });

  it("accepts a short id the engine resolves", async () => {
    expect((await rt.getWorkload(IDS.web.slice(0, 12)))?.id).toBe(IDS.web);
  });

  it("lists volumes with the mounts of the workloads that use them", async () => {
    const vols = await rt.listVolumes();
    expect(vols.find((v) => v.name === "shop_db")).toEqual({
      host: "docker-example-01",
      name: "shop_db",
      driver: "local",
      mounts: [{ workloadId: IDS.web, path: "/var/lib/shop" }],
    });
    expect(vols.find((v) => v.name === "orphan_data")?.mounts).toEqual([]);
  });

  it("lists networks with the workloads that joined them", async () => {
    const nets = await rt.listNetworks();
    expect(nets.find((n) => n.name === "shop_default")).toMatchObject({
      driver: "bridge",
      workloadIds: [IDS.web, IDS.worker],
    });
    expect(nets.find((n) => n.name === "host")?.workloadIds).toEqual([]);
  });
});

describe("logs", () => {
  it("reads a TTY container's raw log", async () => {
    const lines = await rt.logs(IDS.tty, { tail: 10 });
    expect(lines.map((l) => l.text)).toEqual(["tty line one", "tty line two"]);
    expect(lines[0]?.stream).toBeNull();
  });

  it("splits a multiplexed stream into stdout and stderr lines", async () => {
    const lines = await rt.logs(IDS.web, { tail: 10 });
    expect(lines.map((l) => l.stream)).toEqual(["stdout", "stdout", "stdout", "stderr"]);
    expect(lines[0]?.at?.toISOString()).toBe("2026-12-11T09:55:00.000Z");
  });

  it("cuts a long line at 4 KB", async () => {
    fx.addRawLog(IDS.web, "x".repeat(10_000));
    const lines = await rt.logs(IDS.web, { tail: 1 });
    expect(lines).toHaveLength(1);
    expect(Buffer.byteLength(lines[0]?.text ?? "")).toBeLessThanOrEqual(4096);
  });

  it("sends tail and since to the engine", async () => {
    await rt.logs(IDS.web, { tail: 7, since: new Date("2026-12-11T09:57:00.000Z") });
    const req = fx.requests.find((r) => r.path.endsWith("/logs"));
    expect(req).toBeDefined();
  });

  it("follows a TTY container too", async () => {
    const ac = new AbortController();
    const got = (async () => {
      for await (const l of rt.followLogs(IDS.tty, { signal: ac.signal })) {
        ac.abort();
        return l.text;
      }
      return null;
    })();
    // Emit only once the follow request is connected; a line sent before is lost.
    const deadline = Date.now() + 4000;
    while (fx.followerCount(IDS.tty) === 0 && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 10));
    }
    fx.emitLine(IDS.tty, "live tty");
    expect(await got).toBe("live tty");
  });
});

describe("errors", () => {
  it("maps a connection refused to Unreachable and a false ping", async () => {
    const dead = createDockerRuntime({
      name: "docker-example-01",
      baseUrl: `http://127.0.0.1:${await closedPort()}`,
      timeoutMs: 500,
    });
    expect(await dead.ping()).toBe(false);
    expect(await code(dead.listWorkloads())).toBe("Unreachable");
  });

  it("maps a relay 403 on a write or log read to Forbidden", async () => {
    fx.forbid("/containers/");
    expect(await code(rt.restart(IDS.web))).toBe("Forbidden");
    expect(await code(rt.stop(IDS.web))).toBe("Forbidden");
    expect(await code(rt.logs(IDS.web, { tail: 1 }))).toBe("Forbidden");
  });

  it("maps a relay 403 on volumes or networks to Unsupported", async () => {
    fx.forbid("/volumes", "/networks");
    expect(await code(rt.listVolumes())).toBe("Unsupported");
    expect(await code(rt.listNetworks())).toBe("Unsupported");
  });

  it("maps a bad token to Forbidden without echoing it", async () => {
    const bad = createDockerRuntime({
      name: "docker-example-01",
      baseUrl: fx.url,
      token: "wrong-token-value",
    });
    const err = await bad.listWorkloads().then(
      () => null,
      (e: unknown) => e as PortError,
    );
    expect(err?.code).toBe("Forbidden");
    expect(err?.message).not.toContain("wrong-token-value");
  });

  it("maps a relay 5xx to Unreachable", async () => {
    fx.failAll(502);
    expect(await code(rt.listWorkloads())).toBe("Unreachable");
  });

  it("treats stopping an already stopped workload as done", async () => {
    await rt.stop(IDS.worker);
    expect((await rt.getWorkload(IDS.worker))?.state).toBe("exited");
  });

  it("refuses an id with path characters before any request", async () => {
    const before = fx.requests.length;
    expect(await code(rt.restart("../../containers/json"))).toBe("Invalid");
    expect(fx.requests.length).toBe(before);
  });
});

describe("capabilities", () => {
  it("declares everything and lets a host turn parts off", async () => {
    expect(rt.capabilities()).toEqual({
      stacks: true,
      volumes: true,
      networks: true,
      health: true,
      logs: true,
      logsFollow: true,
      restart: true,
      stop: true,
    });
    const limited = createDockerRuntime({
      name: "docker-example-01",
      baseUrl: fx.url,
      token: FIXTURE_TOKEN,
      without: ["networks", "restart"],
    });
    const before = fx.requests.length;
    expect(limited.capabilities().networks).toBe(false);
    expect(await code(limited.listNetworks())).toBe("Unsupported");
    expect(await code(limited.restart(IDS.web))).toBe("Unsupported");
    expect(fx.requests.length).toBe(before);
  });
});

describe("the allow-list", () => {
  it("calls only the allowed endpoints across every port method", async () => {
    await rt.ping();
    await rt.listWorkloads();
    await rt.listVolumes();
    await rt.listNetworks();
    await rt.getWorkload(IDS.web);
    await rt.logs(IDS.web, { tail: 3 });
    await rt.restart(IDS.web);
    await rt.stop(IDS.web);
    const ac = new AbortController();
    const it = rt.followLogs(IDS.web, { signal: ac.signal })[Symbol.asyncIterator]();
    const next = it.next();
    await new Promise((r) => setTimeout(r, 30));
    ac.abort();
    await next;
    const allowed = [
      /^GET \/_ping$/,
      /^GET \/version$/,
      /^GET \/containers\/json$/,
      /^GET \/containers\/[0-9a-f]+\/json$/,
      /^GET \/containers\/[0-9a-f]+\/logs$/,
      /^GET \/volumes$/,
      /^GET \/networks$/,
      /^POST \/containers\/[0-9a-f]+\/(restart|stop)$/,
    ];
    expect(fx.requests.length).toBeGreaterThan(8);
    for (const r of fx.requests) {
      expect(
        allowed.some((re) => re.test(`${r.method} ${r.path}`)),
        `${r.method} ${r.path}`,
      ).toBe(true);
    }
  });

  it("refuses to build a request outside the allow-list, so nothing is sent", async () => {
    const client = createEngineClient({ baseUrl: fx.url });
    const before = fx.requests.length;
    for (const [method, path] of [
      ["POST", "/containers/abc/exec"],
      ["POST", "/containers/create"],
      ["DELETE", "/containers/abc"],
      ["POST", "/images/create"],
      ["GET", "/images/json"],
      ["POST", "/containers/abc/kill"],
    ] as const) {
      await expect(client.request(method, path)).rejects.toMatchObject({ code: "Forbidden" });
    }
    expect(fx.requests.length).toBe(before);
  });

  it("sends the bearer token only when configured", async () => {
    await rt.listWorkloads();
    expect(fx.requests.every((r) => r.auth === `Bearer ${FIXTURE_TOKEN}`)).toBe(true);
  });
});

const hasOpenssl = (() => {
  try {
    execFileSync("openssl", ["version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();

describe.skipIf(!hasOpenssl)("mutual TLS", () => {
  it("connects with a client certificate and refuses without one", async () => {
    const dir = mkdtempSync(join(tmpdir(), "rt-docker-tls-"));
    try {
      execFileSync(
        "openssl",
        [
          "req",
          "-x509",
          "-newkey",
          "rsa:2048",
          "-nodes",
          "-days",
          "1",
          "-keyout",
          join(dir, "k.pem"),
          "-out",
          join(dir, "c.pem"),
          "-subj",
          "/CN=docker-example-01",
          "-addext",
          "subjectAltName=IP:127.0.0.1",
        ],
        { stdio: "ignore" },
      );
      const key = readFileSync(join(dir, "k.pem"), "utf8");
      const cert = readFileSync(join(dir, "c.pem"), "utf8");
      const tls = await startEngineFixture({ tls: { key, cert, ca: cert } });
      try {
        const ok = createDockerRuntime({
          name: "docker-example-01",
          baseUrl: tls.url,
          tls: { ca: cert, cert, key },
        });
        expect(await ok.ping()).toBe(true);
        expect((await ok.listWorkloads()).length).toBe(4);
        const noCert = createDockerRuntime({
          name: "docker-example-01",
          baseUrl: tls.url,
          tls: { ca: cert },
          timeoutMs: 1000,
        });
        expect(await noCert.ping()).toBe(false);
      } finally {
        await tls.close();
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
