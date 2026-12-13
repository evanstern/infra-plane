// Spec 129 SC1: Pi-hole leases parsed through a fixture server with session auth.
import { randomBytes } from "node:crypto";
import { PortError } from "@infra-plane/core";
import { discoveryContract } from "@infra-plane/core/test/contract";
import { describe, expect, it } from "vitest";
import { createPiholeDiscovery } from "../src/index.js";
import { type FakePiholeLeases, startFakePiholeLeases } from "./fake-pihole.js";

const LEASES = [
  {
    expires: 1,
    name: "label-printer-example",
    hwaddr: "02:00:00:00:A0:01",
    ip: "192.0.2.21",
    clientid: "x",
  },
  { expires: 1, name: "*", hwaddr: "02-00-00-00-a0-02", ip: "192.0.2.22", clientid: "y" },
  { expires: 1, name: "junk", hwaddr: "not-a-mac", ip: "", clientid: "z" },
];
const later = () => new Date(Date.now() + 5000);
const password = () => `pw-${randomBytes(6).toString("hex")}`;

const build = (
  server: FakePiholeLeases,
  pw: string,
  env: Record<string, string | undefined> = {},
) =>
  createPiholeDiscovery({
    instance: "pihole-example",
    url: server.url,
    passwordEnv: "PIHOLE_TEST_PW",
    env: { PIHOLE_TEST_PW: pw, ...env },
  });

discoveryContract("discovery-pihole (fixture server)", async () => {
  const pw = password();
  const server = await startFakePiholeLeases(pw, LEASES);
  return {
    port: build(server, pw),
    mac: "02:00:00:00:a0:01",
    unreachable: () =>
      createPiholeDiscovery({
        instance: "down",
        url: "http://127.0.0.1:9",
        passwordEnv: "PIHOLE_TEST_PW",
        env: { PIHOLE_TEST_PW: pw },
      }),
    cleanup: () => server.close(),
  };
});

describe("pihole discovery", () => {
  it("reads leases with a session, normalises MACs, drops unusable rows and closes the session", async () => {
    const pw = password();
    const server = await startFakePiholeLeases(pw, LEASES);
    try {
      const seen = await build(server, pw).observe(later());
      expect(seen.map((s) => [s.mac, s.ip, s.hostname])).toEqual([
        ["02:00:00:00:a0:01", "192.0.2.21", "label-printer-example"],
        ["02:00:00:00:a0:02", "192.0.2.22", null],
      ]);
      expect(server.requests.map((r) => r.line)).toEqual([
        "POST /api/auth",
        "GET /api/dhcp/leases",
        "DELETE /api/auth",
      ]);
      expect(server.requests[1]?.sid).toBe("sid-test-1");
    } finally {
      await server.close();
    }
  });

  it("refuses a wrong or missing password with Forbidden and never echoes the password", async () => {
    const pw = password();
    const server = await startFakePiholeLeases(pw, LEASES);
    try {
      const wrong = password();
      const err = await build(server, wrong)
        .observe(later())
        .then(
          () => null,
          (e: unknown) => e,
        );
      expect(err).toBeInstanceOf(PortError);
      expect((err as PortError).code).toBe("Forbidden");
      expect((err as PortError).message).not.toContain(wrong);
      await expect(
        build(server, pw, { PIHOLE_TEST_PW: undefined }).observe(later()),
      ).rejects.toMatchObject({
        code: "Forbidden",
      });
    } finally {
      await server.close();
    }
  });
});
