// T012 (spec 062): the console websocket. Origin, session and role gates before the upgrade, the
// service's refusals as close codes, frames piped both ways, audit at open and close, and SC-002:
// nothing the browser sees (handshake headers, close reasons, frames) carries a credential,
// ticket or hypervisor address.
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createConsoleUpgrade } from "@infra-plane/api";
import { operationRegistry, PortError } from "@infra-plane/core";
import { createFakeHypervisor } from "@infra-plane/hypervisor-fake";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

const CANARIES = [
  "canary-console-password",
  "PVEVNC:canary-ticket",
  "pve-canary.example.internal",
  ":8006",
];

let h: Harness;
let server: Server;
let base: string;
let port: number;

const start = async (hv: ReturnType<typeof createFakeHypervisor>) => {
  h = await startHarness({ hypervisor: hv });
  server = createServer();
  const upgrade = createConsoleUpgrade({
    config: { publicUrl: ORIGIN },
    store: h.store,
    clock: h.clock,
    audit: h.audit,
    consoleSessions: h.consoleSessions,
  });
  server.on("upgrade", (req, socket, head) => {
    void upgrade(req, socket, head).then((handled) => {
      if (!handled) socket.destroy();
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  port = (server.address() as AddressInfo).port;
  base = `ws://127.0.0.1:${port}`;
};

const cookieOf = async (): Promise<string> => {
  const r = await signIn(h, "operator@example.internal");
  if (!r.cookie) throw new Error("no session cookie");
  return `ip_session=${r.cookie}`;
};

interface Outcome {
  readonly opened: boolean;
  readonly status: number | null;
  readonly body: string;
  readonly handshake: IncomingMessage["headers"] | null;
  readonly frames: Uint8Array[];
  readonly code: number | null;
  readonly reason: string;
  readonly ws: WebSocket | null;
}

/** Connects, collects what the browser would see, and resolves on close or on a refused upgrade. */
const connect = (
  vmid: string | number,
  headers: Record<string, string>,
  opts: { send?: (ws: WebSocket) => void; closeAfterMs?: number } = {},
): Promise<Outcome> =>
  new Promise((resolve) => {
    const frames: Uint8Array[] = [];
    let handshake: IncomingMessage["headers"] | null = null;
    let opened = false;
    const ws = new WebSocket(`${base}/api/console/${vmid}`, "binary", { headers });
    ws.on("upgrade", (res) => {
      handshake = res.headers;
    });
    ws.on("open", () => {
      opened = true;
      opts.send?.(ws);
      if (opts.closeAfterMs !== undefined) setTimeout(() => ws.close(1000), opts.closeAfterMs);
    });
    ws.on("message", (d: Buffer) => frames.push(new Uint8Array(d)));
    ws.on("unexpected-response", (_req, res) => {
      let body = "";
      res.on("data", (c: Buffer) => {
        body += c.toString();
      });
      res.on("end", () =>
        resolve({
          opened,
          status: res.statusCode ?? null,
          body,
          handshake: res.headers,
          frames,
          code: null,
          reason: "",
          ws: null,
        }),
      );
    });
    ws.on("error", () => undefined);
    ws.on("close", (code, reason) =>
      resolve({
        opened,
        status: null,
        body: "",
        handshake,
        frames,
        code,
        reason: reason.toString(),
        ws,
      }),
    );
  });

const text = (f: Uint8Array) => new TextDecoder().decode(f);

describe("console websocket", () => {
  beforeAll(async () => {
    await start(createFakeHypervisor());
  });
  afterAll(async () => {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    await h.close();
  });

  it("pipes frames both ways and audits open and close with the duration", async () => {
    const cookie = await cookieOf();
    const out = await connect(
      9003,
      { origin: ORIGIN, cookie },
      {
        // The browser's reply to the greeting: the server answers with its security types.
        send: (ws) => ws.send(new TextEncoder().encode("RFB 003.008\n")),
        closeAfterMs: 150,
      },
    );
    expect(out.opened).toBe(true);
    expect(text(out.frames[0] as Uint8Array)).toBe("RFB 003.008\n");
    expect(Array.from(out.frames[1] as Uint8Array)).toEqual([1, 1]);
    await new Promise((r) => setTimeout(r, 50));
    const audits = await h.audits();
    const open = audits.find((a) => a.tool === "console.open");
    const close = audits.find((a) => a.tool === "console.close");
    expect(open?.target).toEqual({ vmid: 9003 });
    expect(close?.args).toMatchObject({ reason: "operator" });
    expect(typeof (close?.args as { durationSec: number } | undefined)?.durationSec).toBe("number");
    expect(h.hypervisor.openConsoles()).toBe(0);
  });

  it("refuses a request without a session", async () => {
    const out = await connect(9003, { origin: ORIGIN });
    expect(out.status).toBe(401);
    expect(JSON.parse(out.body).error.code).toBe("unauthenticated");
  });

  it("refuses an agent key (Authorization header)", async () => {
    const cookie = await cookieOf();
    const out = await connect(9003, {
      origin: ORIGIN,
      cookie,
      authorization: "Bearer ipk_example",
    });
    expect(out.status).toBe(401);
  });

  it("refuses a missing or foreign Origin, and audits the refusal", async () => {
    const cookie = await cookieOf();
    for (const headers of [{ cookie }, { cookie, origin: "http://evil.example.internal" }]) {
      const out = await connect(9003, headers);
      expect(out.status).toBe(403);
      expect(JSON.parse(out.body).error.code).toBe("csrf-failed");
    }
    const audits = await h.audits();
    expect(audits.some((a) => a.outcome === "refused" && a.reason?.includes("Origin"))).toBe(true);
    expect(audits.filter((a) => a.tool === "console.open")).toHaveLength(1);
  });

  it("refuses a vmid that is not a number", async () => {
    const cookie = await cookieOf();
    const out = await connect("abc", { origin: ORIGIN, cookie });
    expect(out.status).toBe(400);
  });

  it("closes with the registry code when the VM is stopped", async () => {
    const cookie = await cookieOf();
    h.hypervisor.setStatus(9004, "stopped");
    const out = await connect(9004, { origin: ORIGIN, cookie });
    expect(out.opened).toBe(true);
    expect(out.code).toBe(4409);
    expect(out.reason).toBe("console.unavailable");
  });

  it("closes the second console of one operator on one VM as busy", async () => {
    const cookie = await cookieOf();
    const first = await connect(9002, { origin: ORIGIN, cookie }, { closeAfterMs: 300 });
    void first;
    // Open the second while the first is still up.
    const a = connect(9002, { origin: ORIGIN, cookie }, { closeAfterMs: 400 });
    await new Promise((r) => setTimeout(r, 100));
    const b = await connect(9002, { origin: ORIGIN, cookie });
    expect(b.code).toBe(4409);
    expect(b.reason).toBe("console.busy");
    await a;
  });

  it("has no console operation for agents", () => {
    const ids = operationRegistry.list.map((o) => o.id);
    expect(ids.filter((id) => id.includes("console"))).toEqual([]);
  });
});

describe("console websocket: SC-002, nothing from the hypervisor reaches the browser", () => {
  beforeAll(async () => {
    const hv = createFakeHypervisor();
    // An adapter whose error carries everything it must never show: the console user's password,
    // a ticket and the hypervisor's address.
    hv.openConsole = async () => {
      throw new PortError(
        "Forbidden",
        `login to https://pve-canary.example.internal:8006 failed: ${CANARIES[0]} ${CANARIES[1]}`,
      );
    };
    await start(hv);
  });
  afterAll(async () => {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    await h.close();
  });

  const clean = (s: string) => {
    for (const c of CANARIES) expect(s).not.toContain(c);
  };

  it("a failed open closes with the registry code only", async () => {
    const cookie = await cookieOf();
    const out = await connect(9003, { origin: ORIGIN, cookie });
    expect(out.code).toBe(4409);
    expect(out.reason).toBe("console.unavailable");
    clean(JSON.stringify(out.handshake));
    clean(out.reason);
    clean((await h.audits()).map((a) => JSON.stringify(a)).join("\n"));
  });

  it("a refused upgrade answers the envelope only", async () => {
    const out = await connect(9003, { origin: ORIGIN });
    clean(out.body);
    clean(JSON.stringify(out.handshake));
  });
});

describe("console websocket: handshake headers of a connected console", () => {
  beforeAll(async () => {
    await start(createFakeHypervisor());
  });
  afterAll(async () => {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    await h.close();
  });

  it("holds only the websocket headers", async () => {
    const cookie = await cookieOf();
    const out = await connect(9003, { origin: ORIGIN, cookie }, { closeAfterMs: 100 });
    expect(Object.keys(out.handshake ?? {}).sort()).toEqual([
      "connection",
      "sec-websocket-accept",
      "sec-websocket-protocol",
      "upgrade",
    ]);
    const all = JSON.stringify(out.handshake) + out.frames.map(text).join("");
    clean2(all);
  });
});

const clean2 = (s: string) => {
  for (const c of CANARIES) expect(s).not.toContain(c);
  expect(s).not.toMatch(/set-cookie/i);
};
