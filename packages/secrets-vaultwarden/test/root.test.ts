// Spec 115: the Vaultwarden root-secret source over a fixture `bw serve`. Response shapes are the
// same recalled ones as the inventory fixture (specs/057-secret-inventory/deviations.md); every
// value is built at run time.
import { createServer, type Server } from "node:http";
import { rootSecretContract } from "@infra-plane/core/test/contract";
import { describe, expect, it } from "vitest";
import { createVaultwardenRootSecret, parseRootRef } from "../src/index.js";
import { closedPort } from "./ports.js";

const ITEM_ID = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";

const startBw = async (value: string, opts: { token?: string } = {}) => {
  const item = {
    id: ITEM_ID,
    name: "pve-root",
    notes: `notes-${value}`,
    login: { username: "root@pam!ip-root", password: value },
    fields: [{ name: "secret", value: `field-${value}`, type: 1 }],
  };
  const requests: string[] = [];
  const server: Server = createServer((req, res) => {
    requests.push(`${req.method} ${req.url}`);
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (opts.token && req.headers.authorization !== `Bearer ${opts.token}`) return send(401, {});
    const url = new URL(req.url ?? "/", "http://x");
    if (url.pathname === `/object/item/${ITEM_ID}`) return send(200, { success: true, data: item });
    if (url.pathname === "/list/object/items") {
      const search = url.searchParams.get("search");
      const all = [item, { ...item, id: "other", name: "pve-root-old" }];
      return send(200, {
        success: true,
        data: { data: all.filter((i) => (search ? i.name.includes(search) : true)) },
      });
    }
    return send(404, { success: false });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const addr = server.address();
  if (addr === null || typeof addr === "string") throw new Error("no port");
  return {
    url: `http://127.0.0.1:${addr.port}`,
    requests,
    close: () =>
      new Promise<void>((r) => {
        server.closeAllConnections();
        server.close(() => r());
      }),
  };
};

rootSecretContract("secrets-vaultwarden root over a bw serve fixture", async () => {
  const value = `root-${Math.random().toString(36).slice(2)}`;
  const bw = await startBw(value);
  const dead = await closedPort();
  return {
    source: createVaultwardenRootSecret({ url: bw.url }),
    known: { ref: { kind: "proxmox", name: "pve-root/password" }, value },
    missing: { kind: "proxmox", name: "no-such-item/password" },
    unreachable: () => createVaultwardenRootSecret({ url: `http://127.0.0.1:${dead}` }),
    cleanup: () => bw.close(),
  };
});

describe("vaultwarden root source", () => {
  it("reads by item name or id, and the named field", async () => {
    const value = `root-${Math.random().toString(36).slice(2)}`;
    const bw = await startBw(value);
    try {
      const src = createVaultwardenRootSecret({ url: bw.url });
      const d = new Date(Date.now() + 5000);
      const ref = (name: string) => ({ kind: "proxmox" as const, name });
      expect(await src.read(ref("pve-root"), d)).toBe(value);
      expect(await src.read(ref(`${ITEM_ID}/password`), d)).toBe(value);
      expect(await src.read(ref("pve-root/username"), d)).toBe("root@pam!ip-root");
      expect(await src.read(ref("pve-root/notes"), d)).toBe(`notes-${value}`);
      expect(await src.read(ref("pve-root/secret"), d)).toBe(`field-${value}`);
      await expect(src.read(ref("pve-root/nofield"), d)).rejects.toMatchObject({
        code: "NotFound",
      });
      await expect(src.read(ref("/"), d)).rejects.toMatchObject({ code: "Invalid" });
      // Only reads.
      expect(bw.requests.every((r) => r.startsWith("GET "))).toBe(true);
    } finally {
      await bw.close();
    }
  });

  it("sends the bearer token and maps a refusal to Forbidden", async () => {
    const bw = await startBw("v", { token: "tok-fixture" });
    try {
      const d = new Date(Date.now() + 5000);
      const ref = { kind: "proxmox" as const, name: "pve-root" };
      expect(
        await createVaultwardenRootSecret({ url: bw.url, token: "tok-fixture" }).read(ref, d),
      ).toBe("v");
      await expect(createVaultwardenRootSecret({ url: bw.url }).read(ref, d)).rejects.toMatchObject(
        {
          code: "Forbidden",
        },
      );
    } finally {
      await bw.close();
    }
  });

  it("parses refs", () => {
    expect(parseRootRef("item")).toEqual({ item: "item", field: "password" });
    expect(parseRootRef("my/item/field")).toEqual({ item: "my/item", field: "field" });
    expect(parseRootRef("/x")).toBeNull();
    expect(parseRootRef("x/")).toBeNull();
  });
});
