import { createEnvRootSecret, PortError } from "@infra-plane/core";
import { credentialBrokerContract } from "@infra-plane/core/test/contract";
import { createServer } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { createProxmoxBroker } from "../src/index.js";
import { type FakePve, startFakePve } from "./fake-pve.js";

const future = (ms = 5000) => new Date(Date.now() + ms);

const closedPort = (): Promise<number> =>
  new Promise((resolve, reject) => {
    const s = createServer();
    s.once("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const a = s.address();
      const port = typeof a === "object" && a ? a.port : 0;
      s.close(() => resolve(port));
    });
  });

const brokerFor = (pve: { baseUrl: string; rootValue: string }, role = "IpApply") =>
  createProxmoxBroker({
    baseUrl: pve.baseUrl,
    role,
    root: createEnvRootSecret({ sources: { ROOT: () => pve.rootValue } }),
    rootRef: { kind: "proxmox", name: "ROOT" },
  });

const request = {
  target: { kind: "proxmox", paths: ["/vms/101"] },
  purpose: "vm.start on VM 101",
  planId: "plan-1",
  ttlSeconds: 300,
} as const;

let live: FakePve | undefined;
afterEach(async () => {
  await live?.close();
  live = undefined;
});

credentialBrokerContract("broker-proxmox over a fake PVE API", async () => {
  const pve = await startFakePve();
  const dead = await closedPort();
  return {
    broker: brokerFor(pve),
    request,
    mints: true,
    unreachable: () => brokerFor({ baseUrl: `http://127.0.0.1:${dead}`, rootValue: pve.rootValue }),
    cleanup: () => pve.close(),
  };
});

describe("broker-proxmox", () => {
  it("creates a privilege-separated token with an expiry, grants the role on each path, and deletes it", async () => {
    live = await startFakePve();
    const broker = brokerFor(live);
    const before = Math.floor(Date.now() / 1000);
    const c = await broker.issue(
      { ...request, target: { kind: "proxmox", paths: ["/vms/101", "/storage/backup-store"] } },
      future(),
    );
    expect(c.id).toMatch(/^root@pam!ip-[0-9a-f]{12}$/);
    const minted = live.tokens.get(c.id);
    expect(minted).toBeDefined();
    expect(minted?.privsep).toBe(1);
    expect(minted?.expire).toBeGreaterThanOrEqual(before + 300);
    expect(minted?.expire).toBeLessThanOrEqual(before + 302);
    expect(minted?.comment).toBe("infra-plane plan-1");
    expect(c.expiresAt.getTime()).toBe((minted?.expire ?? 0) * 1000);
    expect(live.acl).toEqual([`/vms/101|IpApply|${c.id}`, `/storage/backup-store|IpApply|${c.id}`]);
    // The credential's value is the PVEAPIToken form of the minted token.
    expect(c.reveal()).toBe(`${c.id}=${minted?.value}`);

    await broker.revoke(c.id, future());
    expect(live.tokens.size).toBe(0);
    expect(live.acl).toEqual([]);
    // A second revoke finds nothing and is not an error.
    await broker.revoke(c.id, future());
  });

  it("deletes the token when the ACL cannot be written", async () => {
    live = await startFakePve();
    live.failAclWith(500);
    await expect(brokerFor(live).issue(request, future())).rejects.toBeInstanceOf(PortError);
    expect(live.tokens.size).toBe(0);
  });

  it("refuses a request that is not a Proxmox one, and a token it did not create", async () => {
    live = await startFakePve();
    const broker = brokerFor(live);
    await expect(
      broker.issue(
        { ...request, target: { kind: "github", repo: "example/infra", permissions: {} } },
        future(),
      ),
    ).rejects.toMatchObject({ code: "Invalid" });
    await expect(
      broker.issue({ ...request, target: { kind: "proxmox", paths: [] } }, future()),
    ).rejects.toMatchObject({ code: "Invalid" });
    await expect(broker.revoke("root@pam!ci", future())).rejects.toMatchObject({ code: "Invalid" });
    // Nothing was sent for the refused revoke.
    expect(live.requests).toEqual([]);
  });

  it("maps a refused root token to Forbidden and never puts a value in the message", async () => {
    live = await startFakePve();
    const wrong = `root@pam!ip-root=${"0".repeat(32)}`;
    const err = await brokerFor({ baseUrl: live.baseUrl, rootValue: wrong })
      .issue(request, future())
      .then(
        () => null,
        (e: unknown) => e,
      );
    expect(err).toBeInstanceOf(PortError);
    expect((err as PortError).code).toBe("Forbidden");
    expect((err as PortError).message).not.toContain("0".repeat(32));
  });

  it("refuses a malformed root secret without echoing it", async () => {
    live = await startFakePve();
    const err = await brokerFor({ baseUrl: live.baseUrl, rootValue: "not-a-token-secret-value" })
      .issue(request, future())
      .then(
        () => null,
        (e: unknown) => e,
      );
    expect((err as PortError).code).toBe("Invalid");
    expect((err as PortError).message).not.toContain("not-a-token-secret-value");
  });

  it("refuses a role that is not a role name", () => {
    expect(() =>
      createProxmoxBroker({
        baseUrl: "http://127.0.0.1:1",
        role: "Ip Apply,Administrator",
        root: createEnvRootSecret({ sources: {} }),
        rootRef: { kind: "proxmox", name: "ROOT" },
      }),
    ).toThrow();
  });
});
