// Spec 129 SC1: NetBox pagination and field mapping against a fixture server.
import { randomBytes } from "node:crypto";
import { createServer, type Server } from "node:http";
import { PortError } from "@infra-plane/core";
import { sourceOfTruthContract } from "@infra-plane/core/test/contract";
import { describe, expect, it } from "vitest";
import { createNetboxSourceOfTruth } from "../src/index.js";

const DATA: Record<string, readonly Record<string, unknown>[]> = {
  "/api/dcim/devices/": [
    {
      id: 1,
      name: "core-switch-example",
      role: { name: "switch" },
      site: { name: "example-site" },
      primary_ip4: { address: "198.51.100.5/24" },
    },
    {
      id: 2,
      name: "nas-example",
      device_role: { name: "storage" },
      site: { name: "example-site" },
      primary_ip4: null,
    },
    { id: 3, name: "ap-example", role: null, site: null, primary_ip4: null },
  ],
  "/api/virtualization/virtual-machines/": [
    { id: 7, name: "guest-example", role: { name: "app" }, site: null, primary_ip4: null },
  ],
  "/api/ipam/ip-addresses/": [
    { address: "198.51.100.6/24", assigned_object: { device: { id: 2 } } },
    { address: "198.51.100.40/24", assigned_object: { virtual_machine: { id: 7 } } },
    { address: "198.51.100.99/24", assigned_object: null },
  ],
  "/api/dcim/interfaces/": [
    { device: { id: 1 }, mac_address: "02:00:00:00:A0:05" },
    {
      device: { id: 2 },
      mac_address: null,
      primary_mac_address: { mac_address: "02-00-00-00-a0-06" },
    },
    { device: { id: 2 }, mac_address: null },
  ],
  "/api/ipam/prefixes/": [{ prefix: "198.51.100.0/24", description: "demo LAN" }],
};

interface Fixture {
  readonly url: string;
  readonly seen: { path: string; auth: string | undefined }[];
  close(): Promise<void>;
}

const start = async (token: string, pageSize = 2): Promise<Fixture> => {
  const seen: Fixture["seen"] = [];
  const server: Server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    seen.push({ path: `${url.pathname}${url.search}`, auth: req.headers.authorization });
    if (req.headers.authorization !== `Token ${token}`) {
      res.statusCode = 403;
      return res.end("{}");
    }
    const rows = DATA[url.pathname];
    if (!rows) {
      res.statusCode = 404;
      return res.end("{}");
    }
    const limit = Math.min(Number(url.searchParams.get("limit") ?? 50), pageSize);
    const offset = Number(url.searchParams.get("offset") ?? 0);
    const results = rows.slice(offset, offset + limit);
    res.setHeader("content-type", "application/json");
    res.end(
      JSON.stringify({
        count: rows.length,
        next: offset + limit < rows.length ? "http://x/next" : null,
        results,
      }),
    );
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const addr = server.address();
  return {
    url: `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}`,
    seen,
    close: () => new Promise<void>((r) => server.close(() => r())),
  };
};

const token = () => `tok-${randomBytes(8).toString("hex")}`;
const later = () => new Date(Date.now() + 5000);
const build = (url: string, t: string | undefined, over: Record<string, unknown> = {}) =>
  createNetboxSourceOfTruth({
    instance: "netbox-example",
    url,
    tokenEnv: "NETBOX_TEST_TOKEN",
    env: { NETBOX_TEST_TOKEN: t },
    ...over,
  });

sourceOfTruthContract("sot-netbox (fixture server)", async () => {
  const t = token();
  const server = await start(t);
  return {
    port: build(server.url, t),
    device: { name: "core-switch-example", mac: "02:00:00:00:a0:05", ip: "198.51.100.5" },
    unreachable: () => build("http://127.0.0.1:9", t),
    forbidden: () => build(server.url, token()),
    cleanup: () => server.close(),
  };
});

describe("netbox adapter", () => {
  it("pages with limit and offset, sends the token header, and maps the fields", async () => {
    const t = token();
    const server = await start(t);
    try {
      const inv = await build(server.url, t).importInventory(later());
      const byName = new Map(inv.devices.map((d) => [d.name, d]));
      expect(byName.get("core-switch-example")).toMatchObject({
        macs: ["02:00:00:00:a0:05"],
        ips: ["198.51.100.5"],
        role: "switch",
        site: "example-site",
        ref: "device:1",
      });
      expect(byName.get("nas-example")).toMatchObject({
        macs: ["02:00:00:00:a0:06"],
        ips: ["198.51.100.6"],
        role: "storage",
      });
      expect(byName.get("guest-example")).toMatchObject({ ips: ["198.51.100.40"], ref: "vm:7" });
      expect(inv.prefixes).toEqual([{ cidr: "198.51.100.0/24", description: "demo LAN" }]);
      // Three devices at two per page: two requests, offsets 0 and 2.
      const devicePages = server.seen
        .filter((s) => s.path.startsWith("/api/dcim/devices/"))
        .map((s) => s.path);
      expect(devicePages).toEqual([
        "/api/dcim/devices/?limit=200&offset=0",
        "/api/dcim/devices/?limit=200&offset=2",
      ]);
      expect(server.seen.every((s) => s.auth === `Token ${t}`)).toBe(true);
      expect(server.seen.every((s) => !s.path.includes(t))).toBe(true);
    } finally {
      await server.close();
    }
  });

  it("refuses a missing token and keeps the token out of the message", async () => {
    const t = token();
    const server = await start(t);
    try {
      await expect(build(server.url, undefined).importInventory(later())).rejects.toMatchObject({
        code: "Forbidden",
      });
      const wrong = token();
      const err = await build(server.url, wrong)
        .importInventory(later())
        .then(
          () => null,
          (e: unknown) => e,
        );
      expect(err).toBeInstanceOf(PortError);
      expect((err as PortError).message).not.toContain(wrong);
    } finally {
      await server.close();
    }
  });
});
