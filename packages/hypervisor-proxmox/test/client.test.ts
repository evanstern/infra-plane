import { createServer } from "node:http";
import { PortError } from "@infra-plane/core";
import { describe, expect, it } from "vitest";
import { createPveClient } from "../src/client.js";
import {
  FIXTURE_TOKEN_ID,
  FIXTURE_TOKEN_SECRET,
  startPveFixture,
} from "./fixtures/pve-fixture-server.js";

const code = async (p: Promise<unknown>): Promise<{ code: string; message: string }> => {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(PortError);
  return { code: (err as PortError).code, message: (err as PortError).message };
};

/** Serves one canned response for every request. */
const canned = async (status: number, message: string, body: object = { data: null }) => {
  const server = createServer((_req, res) => {
    res.statusMessage = message;
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const addr = server.address();
  if (addr === null || typeof addr === "string") throw new Error("no port");
  return {
    url: `http://127.0.0.1:${addr.port}`,
    close: () =>
      new Promise<void>((r) => {
        server.closeAllConnections();
        server.close(() => r());
      }),
  };
};

const SECRET = "s3cret-value-that-must-not-leak";
const client = (baseUrl: string, timeoutMs?: number) =>
  createPveClient({
    baseUrl,
    tokenId: FIXTURE_TOKEN_ID,
    tokenSecret: SECRET,
    ...(timeoutMs ? { timeoutMs } : {}),
  });

describe("pve client error mapping", () => {
  it("reads data on success and sends the token header", async () => {
    const fx = await startPveFixture();
    try {
      const ok = createPveClient({
        baseUrl: fx.baseUrl,
        tokenId: FIXTURE_TOKEN_ID,
        tokenSecret: FIXTURE_TOKEN_SECRET,
      });
      expect(await ok.get("/nodes")).toHaveLength(2);
      const bad = await code(client(fx.baseUrl).get("/nodes"));
      expect(bad).toEqual({ code: "Forbidden", message: "authentication failed" });
    } finally {
      await fx.close();
    }
  });

  const cases: [string, number, string, string][] = [
    [
      "403 names the privilege",
      403,
      "Permission check failed (/vms/101, VM.PowerMgmt)",
      "Forbidden",
    ],
    [
      "500 does not exist",
      500,
      "Configuration file 'nodes/pve-a/qemu-server/9.conf' does not exist",
      "NotFound",
    ],
    ["500 locked", 500, "VM is locked (backup)", "Conflict"],
    ["400 parameter", 400, "Parameter verification failed.", "Invalid"],
    ["502 gateway", 502, "Bad Gateway", "Unreachable"],
  ];
  for (const [label, status, message, expected] of cases) {
    it(label, async () => {
      const srv = await canned(status, message);
      try {
        const err = await code(client(srv.url).post("/nodes/pve-a/qemu/101/status/start"));
        expect(err.code).toBe(expected);
        if (status === 403) expect(err.message).toContain("VM.PowerMgmt");
      } finally {
        await srv.close();
      }
    });
  }

  it("a connection failure is Unreachable", async () => {
    const srv = await canned(200, "OK");
    await srv.close();
    expect((await code(client(srv.url).get("/nodes"))).code).toBe("Unreachable");
  });

  it("a timeout is Unreachable", async () => {
    const server = createServer(() => {});
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const addr = server.address();
    if (addr === null || typeof addr === "string") throw new Error("no port");
    try {
      const err = await code(client(`http://127.0.0.1:${addr.port}`, 50).get("/nodes"));
      expect(err.code).toBe("Unreachable");
      expect(err.message).toContain("timed out");
    } finally {
      server.closeAllConnections();
      server.close();
    }
  });

  it("the secret never appears in an error message", async () => {
    const leaky = await canned(500, `boom ${SECRET}`, { data: null, message: `echo ${SECRET}` });
    const dead = await canned(200, "OK");
    await dead.close();
    const fx = await startPveFixture();
    try {
      const results = await Promise.all([
        code(client(leaky.url).get("/nodes")),
        code(client(dead.url).get("/nodes")),
        code(client(fx.baseUrl).get("/nodes")),
      ]);
      for (const r of results) expect(r.message).not.toContain(SECRET);
    } finally {
      await leaky.close();
      await fx.close();
    }
  });
});

describe("pve client delete", () => {
  it("sends DELETE with its parameters in the query string and no body", async () => {
    const seen = { method: "", url: "", body: "" };
    const server = createServer((req, res) => {
      seen.method = req.method ?? "";
      seen.url = req.url ?? "";
      req.on("data", (c: Buffer) => {
        seen.body += c.toString();
      });
      req.on("end", () => {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ data: "UPID:n:0:0:0:qmdestroy:1:u@pve:" }));
      });
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const addr = server.address();
    if (addr === null || typeof addr === "string") throw new Error("no port");
    try {
      const out = await createPveClient({
        baseUrl: `http://127.0.0.1:${addr.port}`,
        tokenId: FIXTURE_TOKEN_ID,
        tokenSecret: FIXTURE_TOKEN_SECRET,
      }).delete("/nodes/n/qemu/9900", { purge: 1, "destroy-unreferenced-disks": 1 });
      expect(out).toBe("UPID:n:0:0:0:qmdestroy:1:u@pve:");
      expect(seen.method).toBe("DELETE");
      expect(seen.url).toBe("/api2/json/nodes/n/qemu/9900?purge=1&destroy-unreferenced-disks=1");
      expect(seen.body).toBe("");
    } finally {
      server.closeAllConnections();
      await new Promise<void>((r) => server.close(() => r()));
    }
  });
});
