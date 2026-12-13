// Spec 115: the credential service and the credential value's shape. The fake broker stands in for
// a target; the mini store holds the records.
import { inspect } from "node:util";
import { describe, expect, it } from "vitest";
import { createAuditService } from "../src/app/audit-service.js";
import { createEnvRootSecret } from "../src/app/credentials/env-root.js";
import { createFakeBroker } from "../src/app/credentials/fake-broker.js";
import { withCredentialBroker } from "../src/app/credentials/forge.js";
import { createCredentialsRevokeRetryJob } from "../src/app/credentials/job.js";
import {
  type CredentialRecord,
  CredentialsUnavailableError,
  createCredentialService,
} from "../src/app/credentials/service.js";
import { createStaticBroker } from "../src/app/credentials/static-broker.js";
import type { AuditEntry } from "../src/domain/audit.js";
import { createIssuedCredential } from "../src/ports/credential-broker.js";
import type { ForgeChangePort } from "../src/ports/forge-change.js";
import { createMiniStore } from "./support/mini-store.js";

const setup = (opts: { now?: () => Date } = {}) => {
  let t = Date.parse("2026-03-01T00:00:00.000Z");
  const clock = opts.now ?? (() => new Date(t));
  const store = createMiniStore();
  const audit = createAuditService(store, clock);
  const proxmox = createFakeBroker({ kind: "proxmox", clock });
  const github = createFakeBroker({ kind: "github", clock });
  const service = createCredentialService({
    store,
    audit,
    clock,
    brokers: [
      { broker: proxmox, root: { source: "vaultwarden", name: "pve-root/token" } },
      { broker: github, root: null },
    ],
  });
  return { store, audit, proxmox, github, service, advance: (ms: number) => (t += ms) };
};

const request = {
  target: { kind: "proxmox", paths: ["/vms/101"] } as const,
  purpose: "vm.start on VM 101",
  planId: "plan-1",
  ttlSeconds: 120,
};

describe("IssuedCredential", () => {
  it("shows its id and nothing else through JSON, string and inspect", () => {
    const value = `value-${Math.random().toString(36).slice(2)}-${Date.now()}`;
    const c = createIssuedCredential(
      { id: "cred-1", kind: "proxmox", expiresAt: new Date(0) },
      value,
    );
    expect(c.reveal()).toBe(value);
    for (const shown of [
      JSON.stringify(c),
      JSON.stringify({ nested: [c] }),
      String(c),
      `${c}`,
      inspect(c, { depth: 10 }),
      inspect({ a: { b: c } }, { depth: 10 }),
    ]) {
      expect(shown).not.toContain(value);
      expect(shown).toContain("cred-1");
    }
    expect(JSON.parse(JSON.stringify(c))).toEqual({ id: "cred-1" });
  });
});

describe("the static broker", () => {
  it("does not mint, so the service asks it for nothing", async () => {
    const t = setup();
    const staticBroker = createStaticBroker({ kind: "proxmox", read: () => "configured" });
    const service = createCredentialService({
      store: t.store,
      audit: t.audit,
      clock: () => new Date(),
      brokers: [{ broker: staticBroker, root: null }],
    });
    expect(service.mints("proxmox")).toBe(false);
    expect(service.mints("github")).toBe(false);
    expect(await service.issue({ kind: "proxmox", request })).toBeNull();
    expect(await service.issue({ kind: "github", request })).toBeNull();
    const view = await service.view();
    expect(view.adapters).toEqual([
      { kind: "proxmox", adapter: "static", mints: false, rootSource: null, rootName: null },
    ]);
    expect(view.recent).toEqual([]);
  });
});

describe("the credential service", () => {
  it("issues, records the id and times, and revokes", async () => {
    const t = setup();
    const c = await t.service.issue({ kind: "proxmox", request });
    expect(c).not.toBeNull();
    if (!c) return;
    expect(t.proxmox.live()).toEqual([c.id]);
    let view = await t.service.view();
    expect(view.recent).toHaveLength(1);
    expect(view.recent[0]).toMatchObject({
      id: c.id,
      kind: "proxmox",
      adapter: "fake",
      planId: "plan-1",
      purpose: "vm.start on VM 101",
      state: "issued",
      revokedAt: null,
    });
    await t.service.revoke(c, "plan-1");
    expect(t.proxmox.live()).toEqual([]);
    view = await t.service.view();
    expect(view.recent[0]?.state).toBe("revoked");
    expect(view.recent[0]?.revokedAt).not.toBeNull();
    expect(view.adapters.find((a) => a.kind === "proxmox")).toEqual({
      kind: "proxmox",
      adapter: "fake",
      mints: true,
      rootSource: "vaultwarden",
      rootName: "pve-root/token",
    });
  });

  it("lists only the most recent ones", async () => {
    const t = setup();
    for (let i = 0; i < 25; i++) {
      t.advance(1000);
      const c = await t.service.issue({ kind: "proxmox", request });
      if (c) await t.service.revoke(c, null);
    }
    expect((await t.service.view()).recent).toHaveLength(20);
    expect((await t.service.view(5)).recent).toHaveLength(5);
  });

  it("fails with CredentialsUnavailableError and records nothing when the broker is down", async () => {
    const t = setup();
    t.proxmox.failIssue = true;
    await expect(t.service.issue({ kind: "proxmox", request })).rejects.toBeInstanceOf(
      CredentialsUnavailableError,
    );
    expect((await t.service.view()).recent).toEqual([]);
  });

  it("audits a failed revoke and retries it until it works", async () => {
    const t = setup();
    const c = await t.service.issue({ kind: "proxmox", request });
    if (!c) throw new Error("no credential");
    t.proxmox.failRevoke = true;
    await t.service.revoke(c, "plan-1");
    expect(t.proxmox.live()).toEqual([c.id]);
    const audit = (await t.store.query<AuditEntry>("audit", {}, { limit: 50 })).items;
    const failed = audit.find((e) => e.tool === "credentials.revoke_failed");
    expect(failed).toMatchObject({
      outcome: "failed",
      planId: "plan-1",
      target: { kind: "proxmox", credentialId: c.id },
    });
    expect((await t.service.view()).recent[0]?.state).toBe("revoke_failed");

    // Still down: the retry fails and is audited again.
    expect(await t.service.retryRevocations()).toEqual({
      checked: 1,
      revoked: 0,
      failed: 1,
      expired: 0,
    });
    t.proxmox.failRevoke = false;
    expect(await t.service.retryRevocations()).toEqual({
      checked: 1,
      revoked: 1,
      failed: 0,
      expired: 0,
    });
    expect(t.proxmox.live()).toEqual([]);
    expect((await t.service.view()).recent[0]?.state).toBe("revoked");
    // Nothing left open.
    expect((await t.service.retryRevocations()).checked).toBe(0);
  });

  it("stops retrying a credential once it has expired", async () => {
    const t = setup();
    const c = await t.service.issue({ kind: "proxmox", request });
    if (!c) throw new Error("no credential");
    t.proxmox.failRevoke = true;
    await t.service.revoke(c, null);
    t.advance(121_000);
    expect(await t.service.retryRevocations()).toEqual({
      checked: 1,
      revoked: 0,
      failed: 0,
      expired: 1,
    });
    const rec = (await t.store.query<CredentialRecord>("credential", {}, { limit: 5 })).items[0];
    expect(rec?.open).toBe(false);
    expect((await t.service.view()).recent[0]?.state).toBe("expired");
  });

  it("the retry job reports counts and fails while any revoke still fails", async () => {
    const t = setup();
    const c = await t.service.issue({ kind: "proxmox", request });
    if (!c) throw new Error("no credential");
    t.proxmox.failRevoke = true;
    await t.service.revoke(c, null);
    const job = createCredentialsRevokeRetryJob(t.service);
    expect(job.id).toBe("credentials.revoke-retry");
    const ctx = {
      now: new Date(),
      deadline: new Date(Date.now() + 5000),
      signal: new AbortController().signal,
      clock: () => new Date(),
      sources: [],
    };
    const failing = await job.run(ctx, {});
    expect(failing.outcome).toBe("failed");
    expect(failing.summary).toContain("1 still failing");
    t.proxmox.failRevoke = false;
    const ok = await job.run(ctx, {});
    expect(ok.outcome).toBe("succeeded");
    expect(ok.summary).toContain("1 revoked");
  });
});

describe("the env root source", () => {
  it("reads through a named reader and never keeps the value", async () => {
    const root = createEnvRootSecret({
      sources: { pve: () => "user@pve!tok=abc", empty: () => "" },
    });
    const deadline = new Date(Date.now() + 5000);
    expect(await root.read({ kind: "proxmox", name: "pve" }, deadline)).toBe("user@pve!tok=abc");
    await expect(root.read({ kind: "proxmox", name: "empty" }, deadline)).rejects.toMatchObject({
      code: "NotFound",
    });
    await expect(root.read({ kind: "proxmox", name: "nope" }, deadline)).rejects.toMatchObject({
      code: "NotFound",
    });
  });
});

describe("withCredentialBroker (forge changes)", () => {
  const openRequest = {
    repo: "example/infra",
    base: "main",
    branch: "change-1",
    title: "a change",
    body: "",
    files: [{ path: "a.txt", content: "x" }],
  };

  const recordingForge = () => {
    const seen: (string | null)[] = [];
    const port: ForgeChangePort = {
      name: "recording",
      readFile: async () => null,
      openPullRequest: async (_req, _deadline, o) => {
        seen.push(o?.credential?.id ?? null);
        return { number: 1, url: "https://forge.example.internal/1" };
      },
    };
    return { port, seen };
  };

  it("returns the port unchanged when no broker mints", () => {
    const t = setup();
    const { port } = recordingForge();
    const staticOnly = createCredentialService({
      store: t.store,
      audit: t.audit,
      clock: () => new Date(),
      brokers: [{ broker: createStaticBroker({ kind: "github", read: () => "x" }), root: null }],
    });
    expect(withCredentialBroker(port, staticOnly)).toBe(port);
    expect(withCredentialBroker(port, undefined)).toBe(port);
  });

  it("opens the pull request with a credential for that repository and revokes it", async () => {
    const t = setup();
    const { port, seen } = recordingForge();
    const wrapped = withCredentialBroker(port, t.service);
    const out = await wrapped.openPullRequest(openRequest, new Date(Date.now() + 5000));
    expect(out.number).toBe(1);
    expect(seen).toEqual(["fake-github-1"]);
    expect(t.github.requests[0]?.target).toEqual({
      kind: "github",
      repo: "example/infra",
      permissions: { contents: "write", pull_requests: "write" },
    });
    expect(t.github.live()).toEqual([]);
    expect(t.github.revoked()).toEqual(["fake-github-1"]);
  });

  it("revokes when the write fails, and writes nothing when it cannot issue", async () => {
    const t = setup();
    const failing: ForgeChangePort = {
      name: "failing",
      readFile: async () => null,
      openPullRequest: async () => {
        throw new Error("write failed");
      },
    };
    const wrapped = withCredentialBroker(failing, t.service);
    await expect(wrapped.openPullRequest(openRequest, new Date(Date.now() + 5000))).rejects.toThrow(
      "write failed",
    );
    expect(t.github.live()).toEqual([]);

    const { port, seen } = recordingForge();
    t.github.failIssue = true;
    await expect(
      withCredentialBroker(port, t.service).openPullRequest(
        openRequest,
        new Date(Date.now() + 5000),
      ),
    ).rejects.toThrow(/credentials\.unavailable|could not issue/);
    expect(seen).toEqual([]);
  });
});
