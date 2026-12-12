import { createServer } from "node:net";
import { createEnvRootSecret, PortError } from "@infra-plane/core";
import { credentialBrokerContract } from "@infra-plane/core/test/contract";
import { afterEach, describe, expect, it } from "vitest";
import { createGithubAppBroker, GITHUB_TOKEN_LIFETIME_SECONDS, signAppJwt } from "../src/index.js";
import { type FakeGithub, startFakeGithub } from "./fake-github.js";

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

const brokerFor = (
  gh: { apiUrl: string; privateKeyPem: string; appId: string; installationId: string },
  over: { installationId?: string | undefined; apiUrl?: string } = {},
) =>
  createGithubAppBroker({
    apiUrl: over.apiUrl ?? gh.apiUrl,
    appId: gh.appId,
    ...("installationId" in over
      ? over.installationId !== undefined
        ? { installationId: over.installationId }
        : {}
      : { installationId: gh.installationId }),
    root: createEnvRootSecret({ sources: { KEY: () => gh.privateKeyPem } }),
    rootRef: { kind: "github", name: "KEY" },
  });

const request = {
  target: {
    kind: "github",
    repo: "example/infra",
    permissions: { contents: "write", pull_requests: "write" },
  },
  purpose: "open a pull request on example/infra",
  planId: null,
  ttlSeconds: 600,
} as const;

let live: FakeGithub | undefined;
afterEach(async () => {
  await live?.close();
  live = undefined;
});

credentialBrokerContract("broker-github-app over a fake GitHub API", async () => {
  const gh = await startFakeGithub();
  const dead = await closedPort();
  return {
    broker: brokerFor(gh),
    request,
    mints: true,
    fixedLifetimeSeconds: GITHUB_TOKEN_LIFETIME_SECONDS,
    unreachable: () => brokerFor(gh, { apiUrl: `http://127.0.0.1:${dead}` }),
    cleanup: () => gh.close(),
  };
});

describe("broker-github-app", () => {
  it("asks for a token limited to the repository and the permissions, signed as the App", async () => {
    live = await startFakeGithub();
    const c = await brokerFor(live).issue(request, future());
    expect(live.tokens.get(c.reveal())).toEqual({
      repositories: ["infra"],
      permissions: { contents: "write", pull_requests: "write" },
    });
    expect(c.id).toMatch(/^ghapp-[0-9a-f]{12}$/);
    // GitHub's own hour, as the reply says.
    expect(c.expiresAt.getTime()).toBeGreaterThan(Date.now() + 3000_000);
    // The JWT: issued in the past for skew, valid under ten minutes.
    const claim = live.claims[0];
    expect(claim?.iss).toBe(live.appId);
    expect((claim?.exp ?? 0) - (claim?.iat ?? 0)).toBeLessThanOrEqual(600);
    expect(claim?.iat).toBeLessThanOrEqual(Math.floor(Date.now() / 1000));
  });

  it("finds the installation of the repository when none is configured", async () => {
    live = await startFakeGithub();
    const c = await brokerFor(live, { installationId: undefined }).issue(request, future());
    expect(live.requests).toEqual([
      "GET /repos/example/infra/installation",
      `POST /app/installations/${live.installationId}/access_tokens`,
    ]);
    expect(live.tokens.has(c.reveal())).toBe(true);
  });

  it("revokes the installation token, and a second revoke is quiet", async () => {
    live = await startFakeGithub();
    const broker = brokerFor(live);
    const c = await broker.issue(request, future());
    await broker.revoke(c.id, future());
    expect(live.tokens.size).toBe(0);
    await broker.revoke(c.id, future());
    // An id this process never issued has nothing to end here.
    await broker.revoke("ghapp-ffffffffffff", future());
  });

  it("maps a refused key to Forbidden without a key, JWT or token in the message", async () => {
    live = await startFakeGithub();
    const other = await startFakeGithub();
    try {
      const wrong = createGithubAppBroker({
        apiUrl: live.apiUrl,
        appId: live.appId,
        installationId: live.installationId,
        // A key the fake does not know.
        root: createEnvRootSecret({ sources: { KEY: () => other.privateKeyPem } }),
        rootRef: { kind: "github", name: "KEY" },
      });
      const err = await wrong.issue(request, future()).then(
        () => null,
        (e: unknown) => e,
      );
      expect(err).toBeInstanceOf(PortError);
      expect((err as PortError).code).toBe("Forbidden");
      for (const secret of [live.privateKeyPem, other.privateKeyPem]) {
        expect((err as PortError).message).not.toContain(secret.slice(40, 80));
      }
    } finally {
      await other.close();
    }
  });

  it("refuses a request that is not a GitHub one, a bad repository and an unusable key", async () => {
    live = await startFakeGithub();
    const broker = brokerFor(live);
    await expect(
      broker.issue({ ...request, target: { kind: "proxmox", paths: ["/vms/1"] } }, future()),
    ).rejects.toMatchObject({ code: "Invalid" });
    await expect(
      broker.issue(
        {
          ...request,
          target: { kind: "github", repo: "no-slash", permissions: { contents: "read" } },
        },
        future(),
      ),
    ).rejects.toMatchObject({ code: "Invalid" });
    await expect(
      broker.issue(
        { ...request, target: { kind: "github", repo: "example/infra", permissions: {} } },
        future(),
      ),
    ).rejects.toMatchObject({ code: "Invalid" });
    expect(() => signAppJwt("1", "not a pem", new Date())).toThrow(/cannot sign/);
    // Nothing was sent for any of them.
    expect(live.requests).toEqual([]);
  });
});
