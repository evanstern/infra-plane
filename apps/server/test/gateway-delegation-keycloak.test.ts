// Spec 180 T006: the Keycloak adapter wired from config, and through the relay against a stand-in
// token endpoint (a fetch stub: nothing leaves the process).
import { createDelegationBroker } from "@infra-plane/gateway";
import { describe, expect, it } from "vitest";
import { ConfigError, type Env, loadConfig } from "../src/config.js";
import { buildDelegationPorts } from "../src/gateway-wiring.js";
import { errOf, rpc, setup178 } from "./gateway-178-support.js";

// fake key and token strings, built at runtime (not secrets); TASK-205
const fill = "0123456789abcdef";
const fakeToken = ["h", "eyJqdGkiOiJrYy0xIn0", "s"].join(".");

const base: Env = {
  IP_PUBLIC_URL: "https://gateway.example.internal",
  IP_DATABASE_URL: "postgres://ip:ip-db-pass@db.example.internal/ip",
  IP_SESSION_SECRET: "s3cr3t-value-that-is-long-enough-123456",
  IP_OIDC_ISSUER: "https://id.example.internal",
  IP_OIDC_CLIENT_ID: "infra-plane",
  IP_OIDC_CLIENT_SECRET: "client-secret-value",
  IP_OIDC_OPERATOR_GROUP: "ops",
  IP_HYPERVISOR: "fake",
  IP_DELEGATION_ADAPTERS: "keycloak",
  // the adapter needs the operator's refresh token kept (spec 180 D7)
  IP_OIDC_KEEP_REFRESH_TOKEN: "on",
  IP_SESSION_TOKEN_KEY_ENV: "TOKEN_KEY",
  TOKEN_KEY: fill.repeat(4),
};
const kcEnv: Env = {
  IP_DELEGATION_KEYCLOAK_URL: "https://auth.example.internal/realms/demo/",
  IP_DELEGATION_KEYCLOAK_CLIENT_ID: "ip-exchange",
  IP_DELEGATION_KEYCLOAK_CLIENT_SECRET_ENV: "KC_SECRET",
  KC_SECRET: "exchange-client-secret-777",
};
const doc = "docs/identity/delegation-keycloak.md";

const problems = (env: Env): string => {
  try {
    loadConfig({ ...base, ...env });
  } catch (err) {
    if (err instanceof ConfigError) return err.problems.join("\n");
    throw err;
  }
  throw new Error("expected ConfigError");
};

describe("keycloak configuration", () => {
  it("reads a valid setup, defaulting the mode and timeout, and keeps the secret out of the config", () => {
    const c = loadConfig({
      ...base,
      ...kcEnv,
      IP_DELEGATION_KEYCLOAK_AGENT_CLIENTS:
        "key-1=agent-one:AGENT_SECRET, key-2=agent-two:AGENT_SECRET",
      AGENT_SECRET: "agent-secret-value",
    }).delegation.keycloak;
    expect(c).toEqual({
      url: "https://auth.example.internal/realms/demo",
      clientId: "ip-exchange",
      clientSecretEnv: "KC_SECRET",
      mode: "standard",
      timeoutMs: 5000,
      agentClients: {
        "key-1": { clientId: "agent-one", secretEnv: "AGENT_SECRET" },
        "key-2": { clientId: "agent-two", secretEnv: "AGENT_SECRET" },
      },
    });
    expect(JSON.stringify(c)).not.toContain("exchange-client-secret-777");
  });

  it("requires its keys, names the docs page, and checks the secret variable", () => {
    const p = problems({});
    for (const k of ["URL", "CLIENT_ID", "CLIENT_SECRET_ENV"]) {
      expect(p).toContain(
        `IP_DELEGATION_KEYCLOAK_${k}: is required for the keycloak adapter (see ${doc})`,
      );
    }
    expect(problems({ ...kcEnv, KC_SECRET: "" })).toContain(
      `IP_DELEGATION_KEYCLOAK_CLIENT_SECRET_ENV: KC_SECRET is not set (see ${doc})`,
    );
    expect(problems({ ...kcEnv, IP_DELEGATION_KEYCLOAK_URL: "nope" })).toContain(
      `IP_DELEGATION_KEYCLOAK_URL: must be an http(s) URL (see ${doc})`,
    );
    expect(problems({ ...kcEnv, IP_DELEGATION_KEYCLOAK_MODE: "magic" })).toContain(
      `must be "standard" or "jwt-grant" (see ${doc})`,
    );
    expect(problems({ ...kcEnv, IP_DELEGATION_KEYCLOAK_AGENT_CLIENTS: "oops" })).toContain(
      "must look like <agent key id>=<client id>:<SECRET_ENV_NAME>",
    );
  });

  it("refuses its keys while keycloak is off", () => {
    expect(
      problems({
        IP_DELEGATION_ADAPTERS: "fake",
        IP_DELEGATION_KEYCLOAK_URL: "https://x.example.internal",
      }),
    ).toContain("is set but keycloak is not in IP_DELEGATION_ADAPTERS");
  });
});

describe("keycloak through the relay", () => {
  const build = async (status = 200) => {
    const posts: URLSearchParams[] = [];
    const fetchStub: typeof fetch = async (url, init) => {
      expect(String(url)).toBe(
        "https://auth.example.internal/realms/demo/protocol/openid-connect/token",
      );
      posts.push(new URLSearchParams(String(init?.body)));
      return status === 200
        ? new Response(JSON.stringify({ access_token: fakeToken, expires_in: 300 }), { status })
        : new Response(JSON.stringify({ error: "access_denied" }), { status });
    };
    const config = loadConfig({ ...base, ...kcEnv });
    const ports = buildDelegationPorts(config, {
      clock: () => new Date("2026-12-17T12:00:00.000Z"),
      readEnv: (n) => (n === "KC_SECRET" ? "exchange-client-secret-777" : undefined),
      subjectTokens: { subjectToken: async (id) => (id === "op" ? "operator-kc-access" : null) },
      fetch: fetchStub,
    });
    const t = await setup178({
      demo: {
        policy: "all",
        delegation: { adapter: "keycloak", audience: "tickets", scopes: ["read"] },
      },
      gateway: {
        delegation: createDelegationBroker({
          ports,
          clock: () => new Date("2026-12-17T12:00:00.000Z"),
        }),
      },
    });
    return { t, posts };
  };

  it("exchanges the key owner's token and sends the Keycloak token upstream", async () => {
    const { t, posts } = await build();
    const r = await t.call(rpc(1, "tools/call", { name: "echo", arguments: {} }));
    expect(r.status).toBe(200);
    expect(posts[0]?.get("subject_token")).toBe("operator-kc-access");
    expect(posts[0]?.get("audience")).toBe("tickets");
    expect(t.demo.received.at(-1)?.target.headers.Authorization).toBe(`Bearer ${fakeToken}`);
    const e = (await t.entries()).filter((x) => x.tool === "gateway.tools/call").at(-1);
    expect(e?.target).toMatchObject({
      delegation: { adapter: "keycloak", tokenId: "kc-1", audience: "tickets" },
    });
    expect(JSON.stringify(await t.entries())).not.toContain("operator-kc-access");
  });

  it("a refusal from Keycloak refuses the call and sends nothing upstream", async () => {
    const { t } = await build(403);
    const r = await t.call(rpc(1, "tools/call", { name: "echo", arguments: {} }));
    expect(errOf(r).data.error.code).toBe("delegation.refused");
    expect(t.demo.received.filter((m) => m.message.method === "tools/call")).toHaveLength(0);
  });
});
