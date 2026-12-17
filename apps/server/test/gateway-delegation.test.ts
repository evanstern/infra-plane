// Spec 180 T004: the relay asks the delegation port for upstreams that set `delegation`, sends the
// token in place of the configured header, audits its id (never its value) and fails closed.
import {
  createDelegationBroker,
  createFakeDelegation,
  createGatewayUpstreams,
  fakeDelegatedToken,
} from "@infra-plane/gateway";
import { createStubMcpUpstream } from "@infra-plane/gateway/test/contract";
import { createMemoryStore } from "@infra-plane/store-memory";
import { describe, expect, it } from "vitest";
import { ConfigError, type Env, loadConfig } from "../src/config.js";
import { buildDelegationPorts } from "../src/gateway-wiring.js";
import { errOf, rpc, setup178 } from "./gateway-178-support.js";

const DELEGATION = { adapter: "fake", audience: "https://demo.example.internal" } as const;
const SHARED = "shared-upstream-secret-999";

const build = async (opts: { delegation?: boolean; adapter?: boolean } = {}) => {
  const fake = createFakeDelegation({ clock: () => new Date("2026-12-17T12:00:00.000Z") });
  const broker = createDelegationBroker({
    ports: opts.adapter === false ? [] : [fake],
    clock: () => new Date("2026-12-17T12:00:00.000Z"),
  });
  const t = await setup178({
    demo: {
      policy: "all",
      headers: [{ name: "Authorization", valueRef: { kind: "env", name: "DEMO_TOKEN" } }],
      ...(opts.delegation === false ? {} : { delegation: DELEGATION }),
    },
    env: { DEMO_TOKEN: `Bearer ${SHARED}` },
    gateway: {
      ...(opts.adapter === false ? {} : { delegation: broker }),
    },
  });
  return { fake, t };
};

const call = rpc(1, "tools/call", { name: "echo", arguments: {} });

describe("delegation in the relay", () => {
  it("without delegation the configured credential is sent, as before", async () => {
    const { t, fake } = await build({ delegation: false });
    const r = await t.call(call);
    expect(r.status).toBe(200);
    expect(t.demo.received.at(-1)?.target.headers.Authorization).toBe(`Bearer ${SHARED}`);
    expect(fake.calls).toHaveLength(0);
  });

  it("sends a delegated token for the key's operator and the acting agent, not the shared one", async () => {
    const { t, fake } = await build();
    const r = await t.call(call);
    expect(r.status).toBe(200);
    const sent = t.demo.received.at(-1)?.target.headers.Authorization;
    expect(sent).toBe(`Bearer ${fakeDelegatedToken(fake.calls[0] as never, 1)}`);
    expect(sent).not.toContain(SHARED);
    expect(fake.calls[0]).toMatchObject({
      subject: { id: "op" },
      actor: { kind: "agent", id: t.keys.both.key.id },
      audience: DELEGATION.audience,
      ttlSeconds: 300,
    });
  });

  it("audits the token id, audience and expiry, and never the token", async () => {
    const { t } = await build();
    await t.call(call);
    const e = (await t.entries()).filter((x) => x.tool === "gateway.tools/call").at(-1);
    expect(e?.target).toMatchObject({
      delegation: {
        adapter: "fake",
        tokenId: "fake-1",
        audience: DELEGATION.audience,
        expiresAt: "2026-12-17T12:05:00.000Z",
      },
    });
    const text = JSON.stringify(await t.entries());
    expect(text).not.toContain("fake.op.agent");
    expect(text).not.toContain(SHARED);
  });

  it("reuses a token for the same subject, actor and audience", async () => {
    const { t, fake } = await build();
    await t.call(call);
    await t.call(call);
    expect(fake.calls).toHaveLength(1);
  });

  it("fails closed when the exchange is unavailable: no call, no fallback, audited", async () => {
    const { t, fake } = await build();
    fake.failWith("delegation.unavailable");
    const before = t.demo.received.length;
    const r = await t.call(call);
    expect(errOf(r).data.error.code).toBe("delegation.unavailable");
    expect(t.demo.received.length).toBe(before);
    const e = (await t.entries()).filter((x) => x.tool === "gateway.tools/call").at(-1);
    expect(e).toMatchObject({ outcome: "failed", reason: "delegation.unavailable" });
    expect(JSON.stringify(await t.entries())).not.toContain(SHARED);
  });

  it("answers delegation.refused when the identity provider says no", async () => {
    const { t, fake } = await build();
    fake.failWith("delegation.refused");
    const r = await t.call(call);
    expect(errOf(r).code).toBe(-32001);
    expect(errOf(r).data.error.code).toBe("delegation.refused");
    const e = (await t.entries()).filter((x) => x.tool === "gateway.tools/call").at(-1);
    expect(e).toMatchObject({ outcome: "refused", reason: "delegation.refused" });
  });

  it("an upstream with delegation and no adapter refuses every call", async () => {
    const { t } = await build({ adapter: false });
    const r = await t.call(call);
    expect(errOf(r).data.error.code).toBe("delegation.unavailable");
    expect(t.demo.received.filter((m) => m.message.method === "tools/call")).toHaveLength(0);
  });

  it("a hook cannot replace the delegated credential", async () => {
    const { fake, t } = await build();
    const hook = {
      id: "inject",
      adapter: "fake",
      stage: "request" as const,
      run: async () => ({
        action: "continue" as const,
        headers: { authorization: "Bearer evil", "X-Trace": "1" },
      }),
    };
    const t2 = await setup178({
      demo: {
        policy: "all",
        headers: [{ name: "Authorization", valueRef: { kind: "env", name: "DEMO_TOKEN" } }],
        delegation: DELEGATION,
      },
      env: { DEMO_TOKEN: `Bearer ${SHARED}` },
      gateway: {
        hooks: [hook],
        delegation: createDelegationBroker({
          ports: [fake],
          clock: () => new Date("2026-12-17T12:00:00.000Z"),
        }),
      },
    });
    await t2.call(call);
    const h = t2.demo.received.at(-1)?.target.headers ?? {};
    expect(h.Authorization).toContain("fake.op.agent");
    expect(h.authorization).toBeUndefined();
    expect(h["X-Trace"]).toBe("1");
    void t;
  });

  it("an operator's pass-through call acts for that operator, and an agent's for its key's owner", async () => {
    const fake = createFakeDelegation();
    const t = await setup178({
      demo: { policy: "all", delegation: DELEGATION, offered: [{ tool: "echo", effect: "read" }] },
      gateway: {
        delegation: createDelegationBroker({ ports: [fake], clock: () => new Date() }),
        subjectOf: async (a) => (a.kind === "agent" ? "op-owner" : undefined),
      },
    });
    const base = { surface: "mcp", server: "demo", tool: "echo", arguments: {} } as const;
    const out = await t.gateway.callExt({
      ...base,
      actor: { kind: "operator", subject: "op-9", issuer: "https://idp.test" },
    });
    expect(out.ok).toBe(true);
    expect(fake.calls[0]).toMatchObject({
      subject: { id: "op-9" },
      actor: { kind: "operator", id: "op-9" },
    });
    await t.gateway.callExt({ ...base, actor: { kind: "agent", keyId: "key-7" } });
    expect(fake.calls.at(-1)).toMatchObject({
      subject: { id: "op-owner" },
      actor: { kind: "agent", id: "key-7" },
    });
    // an operator-less actor is refused, not served with the shared credential
    const calls = t.demo.received.filter((m) => m.message.method === "tools/call").length;
    const none = await t.gateway.callExt({ ...base, actor: { kind: "system" } });
    expect(none.ok).toBe(false);
    expect(t.demo.received.filter((m) => m.message.method === "tools/call")).toHaveLength(calls);
  });

  it("Cedar sees context.delegated for a delegated upstream", async () => {
    const seen: (boolean | undefined)[] = [];
    const fake = createFakeDelegation();
    const t = await setup178({
      demo: {
        policy: "all",
        delegation: DELEGATION,
      },
      gateway: {
        delegation: createDelegationBroker({ ports: [fake], clock: () => new Date() }),
        policy: {
          decide: async (_p, _a, ctx) => {
            seen.push(ctx.delegated);
            return { allowed: true, policyIds: [], reason: null, enforcing: false };
          },
        },
      },
    });
    await t.call(call);
    expect(seen).toContain(true);
    const t2 = await setup178({
      gateway: {
        policy: {
          decide: async (_p, _a, ctx) => {
            seen.push(ctx.delegated);
            return { allowed: true, policyIds: [], reason: null, enforcing: false };
          },
        },
      },
      demo: { policy: "all" },
    });
    seen.length = 0;
    await t2.call(call);
    expect(seen.every((v) => v === false)).toBe(true);
  });
});

describe("a credential is minted only for a call that goes upstream", () => {
  const fresh = () => createFakeDelegation({ clock: () => new Date("2026-12-17T12:00:00.000Z") });
  const brokerOf = (fake: ReturnType<typeof fresh>) =>
    createDelegationBroker({ ports: [fake], clock: () => new Date("2026-12-17T12:00:00.000Z") });
  const upstreamCalls = (t: { demo: { received: { message: { method?: string } }[] } }) =>
    t.demo.received.filter((m) => m.message.method === "tools/call").length;

  it("a call Cedar denies exchanges nothing and is refused as before", async () => {
    const fake = fresh();
    const t = await setup178({
      demo: { policy: "all", delegation: DELEGATION },
      gateway: {
        delegation: brokerOf(fake),
        policy: {
          decide: async () => ({
            allowed: false,
            policyIds: ["p1"],
            reason: "not for you",
            enforcing: true,
          }),
        },
      },
    });
    const r = await t.call(call);
    expect(errOf(r).data.error.code).toBe("authz.denied");
    expect(fake.calls).toHaveLength(0);
    expect(upstreamCalls(t)).toBe(0);
    const e = (await t.entries()).filter((x) => x.tool === "gateway.tools/call").at(-1);
    expect(e?.target).not.toHaveProperty("delegation");
  });

  it("a request hook's refusal exchanges nothing", async () => {
    const fake = fresh();
    const t = await setup178({
      demo: { policy: "all", delegation: DELEGATION },
      gateway: {
        delegation: brokerOf(fake),
        hooks: [
          {
            id: "no",
            adapter: "fake",
            stage: "request" as const,
            run: async () => ({ action: "refuse" as const, message: "no" }),
          },
        ],
      },
    });
    const r = await t.call(call);
    expect(errOf(r).data.error.code).toBe("gateway.hook_refused");
    expect(fake.calls).toHaveLength(0);
  });

  it("a rate-limited call exchanges nothing", async () => {
    const fake = fresh();
    const t = await setup178({
      demo: {
        policy: "all",
        delegation: DELEGATION,
        limits: { perUpstream: { rate: 60, burst: 1 } },
      },
      gateway: { delegation: brokerOf(fake) },
    });
    expect((await t.call(call, { key: t.keys.both.secret })).status).toBe(200);
    expect(fake.calls).toHaveLength(1);
    // Another agent would need a token of its own; the limit refuses it first.
    expect((await t.call(call, { key: t.keys.demoOnly.secret })).status).toBe(429);
    expect(fake.calls).toHaveLength(1);
    expect(upstreamCalls(t)).toBe(1);
  });

  it("an allowed call exchanges exactly once and the token is the one sent", async () => {
    const fake = fresh();
    const t = await setup178({
      demo: { policy: "all", delegation: DELEGATION },
      gateway: {
        delegation: brokerOf(fake),
        policy: {
          decide: async () => ({ allowed: true, policyIds: [], reason: null, enforcing: true }),
        },
      },
    });
    expect((await t.call(call)).status).toBe(200);
    expect(fake.calls).toHaveLength(1);
    expect(t.demo.received.at(-1)?.target.headers.Authorization).toBe(
      `Bearer ${fakeDelegatedToken(fake.calls[0] as never, 1)}`,
    );
  });

  it("a non-call method mints only when it goes upstream, and a refused caller mints nothing", async () => {
    const fake = fresh();
    const t = await setup178({
      demo: { policy: "all", delegation: DELEGATION },
      gateway: { delegation: brokerOf(fake) },
    });
    const refused = await t.call(rpc(1, "tools/list", {}), { key: t.keys.none.secret });
    expect(refused.status).not.toBe(200);
    expect(fake.calls).toHaveLength(0);
    expect((await t.call(rpc(2, "tools/list", {}))).status).toBe(200);
    expect(fake.calls).toHaveLength(1);
  });
});

const base: Env = {
  IP_PUBLIC_URL: "http://localhost:8080",
  IP_DATABASE_URL: "postgres://ip:ip-db-pass@db.example.internal/ip",
  IP_SESSION_SECRET: "s3cr3t-value-that-is-long-enough-123456",
  IP_OIDC_ISSUER: "https://id.example.internal",
  IP_OIDC_CLIENT_ID: "infra-plane",
  IP_OIDC_CLIENT_SECRET: "client-secret-value",
  IP_OIDC_OPERATOR_GROUP: "ops",
  IP_HYPERVISOR: "fake",
};

describe("IP_DELEGATION_ADAPTERS", () => {
  const problems = (env: Env, file?: string): string => {
    try {
      loadConfig(
        { ...base, ...env, ...(file ? { IP_MCP_UPSTREAMS_FILE: "/f.yaml" } : {}) },
        () => file ?? "",
      );
    } catch (err) {
      if (err instanceof ConfigError) return err.problems.join("\n");
      throw err;
    }
    throw new Error("expected ConfigError");
  };

  it("is empty by default and builds no adapter", () => {
    const config = loadConfig(base);
    expect(config.delegation.adapters).toEqual([]);
    expect(buildDelegationPorts(config, { clock: () => new Date() })).toEqual([]);
  });

  it("builds the fake when named", () => {
    const config = loadConfig({ ...base, IP_DELEGATION_ADAPTERS: "fake" });
    expect(buildDelegationPorts(config, { clock: () => new Date() }).map((p) => p.adapter)).toEqual(
      ["fake"],
    );
  });

  it("refuses an unknown adapter and the fake in production, naming the docs page", () => {
    expect(problems({ IP_DELEGATION_ADAPTERS: "okta" })).toContain(
      'unknown adapter "okta"; use a comma list of self-issued, keycloak, fake',
    );
    expect(problems({ IP_DELEGATION_ADAPTERS: "fake", NODE_ENV: "production" })).toContain(
      "fake is not allowed when NODE_ENV=production (see docs/identity/delegation-fake.md)",
    );
  });

  it("an upstream file entry naming an adapter that is not on is a start-up problem", () => {
    const file = `
- name: tickets
  url: https://tickets.example.internal/mcp
  delegation: { adapter: keycloak, audience: tickets }
`;
    expect(problems({}, file)).toContain(
      '"tickets": delegation.adapter keycloak is not turned on; add it to IP_DELEGATION_ADAPTERS (see docs/identity/delegation-keycloak.md)',
    );
    expect(() =>
      loadConfig(
        { ...base, IP_MCP_UPSTREAMS_FILE: "/f.yaml", IP_DELEGATION_ADAPTERS: "fake" },
        () => file.replace("keycloak", "fake"),
      ),
    ).not.toThrow();
  });

  it("an app record naming an adapter that is not on is refused with 422", async () => {
    const svc = createGatewayUpstreams({
      store: createMemoryStore(),
      clock: () => new Date(),
      adapters: { http: createStubMcpUpstream() },
      delegationAdapters: ["fake"],
    });
    const operator = { kind: "operator", subject: "op-1", issuer: "https://idp.test" } as const;
    const fields = {
      url: "https://t.example.internal/mcp",
      delegation: { adapter: "keycloak", audience: "a" },
    } as const;
    await expect(svc.set(operator, "tickets", fields, null)).rejects.toMatchObject({
      code: "mcp_upstream.invalid",
    });
    await expect(
      svc.set(
        operator,
        "tickets",
        { ...fields, delegation: { adapter: "fake", audience: "a" } },
        null,
      ),
    ).resolves.toMatchObject({ delegation: { adapter: "fake" } });
  });
});
