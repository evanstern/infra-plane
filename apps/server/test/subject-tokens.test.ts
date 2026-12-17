// Spec 180 T007: refresh tokens sealed in the session, the SubjectTokenPort over them, the Inbox
// item when no sign-in is usable, and an agent key acting for its owner through Keycloak.
import { randomBytes } from "node:crypto";
import { createSessionManager, type SessionRecord } from "@infra-plane/api";
import {
  type DelegationSignInRecord,
  delegationSignInNeeded,
  openToken,
  PortError,
  type RefreshedTokens,
} from "@infra-plane/core";
import { createKeycloakDelegation } from "@infra-plane/delegation-keycloak";
import { createDelegationBroker } from "@infra-plane/gateway";
import { createMemoryStore } from "@infra-plane/store-memory";
import { describe, expect, it } from "vitest";
import { ConfigError, type Env, loadConfig } from "../src/config.js";
import { createSessionSubjectTokens } from "../src/subject-tokens.js";
import { errOf, rpc, setup178 } from "./gateway-178-support.js";

// fake token string, built at runtime (not a secret); TASK-205
const fakeToken = ["h", "eyJqdGkiOiJrYy0xIn0", "s"].join(".");

const KEY = randomBytes(32);
const REFRESH = "provider-refresh-token-AAA";
let now = new Date("2026-12-17T12:00:00.000Z");
const clock = () => now;

const identityOf = (over: Record<string, unknown> = {}) => ({
  subject: "op",
  issuer: "https://id.example.internal",
  displayName: "Operator",
  groups: [],
  idToken: "id-token-hint",
  ...over,
});

const setup = async (
  opts: { refresh?: (t: string) => Promise<RefreshedTokens>; keep?: boolean } = {},
) => {
  now = new Date("2026-12-17T12:00:00.000Z");
  const store = createMemoryStore();
  const sessions = createSessionManager({
    store,
    clock,
    publicUrl: "https://app.example.internal",
    tokenKey: KEY,
  });
  const refreshCalls: string[] = [];
  let n = 0;
  const identity = {
    refresh: async (t: string) => {
      refreshCalls.push(t);
      if (opts.refresh) return opts.refresh(t);
      n += 1;
      return {
        accessToken: `access-${n}`,
        idToken: `idtoken-${n}`,
        refreshToken: `${REFRESH}-${n}`,
        expiresInSeconds: 300,
      };
    },
  };
  const tokens = createSessionSubjectTokens({ store, identity, key: KEY, clock });
  const signedIn =
    opts.keep === false ? undefined : await sessions.create(identityOf({ refreshToken: REFRESH }));
  return { store, sessions, tokens, refreshCalls, signedIn };
};

describe("the session seals the refresh token", () => {
  it("stores it only sealed, bound to the session id, and sign-out removes it", async () => {
    const { store, sessions, signedIn } = await setup();
    const rec = await store.get<SessionRecord>("session", signedIn?.session.id ?? "");
    expect(rec?.refreshTokenEnc?.startsWith("v1.")).toBe(true);
    expect(JSON.stringify(rec)).not.toContain(REFRESH);
    expect(openToken(KEY, rec?.refreshTokenEnc ?? "", rec?.id ?? "")).toBe(REFRESH);
    expect(openToken(KEY, rec?.refreshTokenEnc ?? "", "another-session")).toBeNull();
    await sessions.end(rec as SessionRecord);
    const after = await store.get<SessionRecord>("session", rec?.id ?? "");
    expect(after?.endedAt).not.toBeNull();
    expect("refreshTokenEnc" in (after ?? {})).toBe(false);
  });

  it("drops the refresh token when there is no key, or the adapter gave none", async () => {
    const store = createMemoryStore();
    const noKey = createSessionManager({ store, clock, publicUrl: "https://app.example.internal" });
    const a = await noKey.create(identityOf({ refreshToken: REFRESH }));
    expect("refreshTokenEnc" in a.session).toBe(false);
    const keyed = createSessionManager({
      store,
      clock,
      publicUrl: "https://app.example.internal",
      tokenKey: KEY,
    });
    const b = await keyed.create(identityOf());
    expect("refreshTokenEnc" in b.session).toBe(false);
    expect(JSON.stringify(await store.query("session", {}, { limit: 10 }))).not.toContain(REFRESH);
  });
});

describe("SubjectTokenPort over the sessions", () => {
  it("refreshes for an access or an ID token, keeps them in memory, and renews near expiry", async () => {
    const { tokens, refreshCalls } = await setup();
    expect(await tokens.subjectToken("op", "access_token")).toBe("access-1");
    expect(await tokens.subjectToken("op", "id_token")).toBe("idtoken-1");
    expect(refreshCalls).toHaveLength(1);
    // 300 s lifetime less the 30 s margin
    now = new Date(now.getTime() + 280_000);
    expect(await tokens.subjectToken("op", "access_token")).toBe("access-2");
    expect(refreshCalls).toEqual([REFRESH, `${REFRESH}-1`]);
  });

  it("writes a rotated refresh token back sealed", async () => {
    const { tokens, store, signedIn } = await setup();
    await tokens.subjectToken("op", "access_token");
    const rec = await store.get<SessionRecord>("session", signedIn?.session.id ?? "");
    expect(openToken(KEY, rec?.refreshTokenEnc ?? "", rec?.id ?? "")).toBe(`${REFRESH}-1`);
    expect(JSON.stringify(rec)).not.toContain(`${REFRESH}-1`);
  });

  it("shares one refresh between concurrent callers (a rotating token is single use)", async () => {
    const { tokens, refreshCalls } = await setup();
    const out = await Promise.all([
      tokens.subjectToken("op", "access_token"),
      tokens.subjectToken("op", "access_token"),
      tokens.subjectToken("op", "id_token"),
    ]);
    expect(out).toEqual(["access-1", "access-1", "idtoken-1"]);
    expect(refreshCalls).toHaveLength(1);
  });

  it("answers null and opens an Inbox record when the operator has no usable sign-in", async () => {
    const none = await setup({ keep: false });
    expect(await none.tokens.subjectToken("op", "access_token")).toBeNull();
    const rec = await none.store.get<DelegationSignInRecord>(
      "delegation-signin",
      (await none.store.query<DelegationSignInRecord>("delegation-signin", {}, { limit: 5 }))
        .items[0]?.id ?? "",
    );
    expect(rec).toMatchObject({ state: "open", count: 1, reason: "no-session" });
    // a second refusal inside a minute does not rewrite the record; after it, it counts
    await none.tokens.subjectToken("op", "access_token");
    expect(
      (await none.store.get<DelegationSignInRecord>("delegation-signin", rec?.id ?? ""))?.count,
    ).toBe(1);
    now = new Date(now.getTime() + 61_000);
    await none.tokens.subjectToken("op", "access_token");
    expect(
      (await none.store.get<DelegationSignInRecord>("delegation-signin", rec?.id ?? ""))?.count,
    ).toBe(2);
    expect(await delegationSignInNeeded.collect({ now, store: none.store } as never)).toHaveLength(
      1,
    );
  });

  it("a refused refresh, or an unreachable provider, is null with its reason; a signed-out operator too", async () => {
    const refused = await setup({
      refresh: async () => {
        throw new PortError("Forbidden", "refresh refused (invalid_grant)");
      },
    });
    expect(await refused.tokens.subjectToken("op", "access_token")).toBeNull();
    const r1 = (
      await refused.store.query<DelegationSignInRecord>("delegation-signin", {}, { limit: 5 })
    ).items[0];
    expect(r1?.reason).toBe("refresh-refused");
    const down = await setup({
      refresh: async () => {
        throw new PortError("Unreachable", "x");
      },
    });
    expect(await down.tokens.subjectToken("op", "access_token")).toBeNull();
    expect(
      (await down.store.query<DelegationSignInRecord>("delegation-signin", {}, { limit: 5 }))
        .items[0]?.reason,
    ).toBe("provider-unreachable");
    const out = await setup();
    await out.sessions.end(out.signedIn?.session as SessionRecord);
    expect(await out.tokens.subjectToken("op", "access_token")).toBeNull();
  });

  it("the Inbox item clears when the operator signs in again", async () => {
    const none = await setup({ keep: false });
    await none.tokens.subjectToken("op", "access_token");
    expect(await delegationSignInNeeded.collect({ now, store: none.store } as never)).toHaveLength(
      1,
    );
    now = new Date(now.getTime() + 5_000);
    await none.sessions.create(identityOf({ refreshToken: REFRESH }));
    expect(await delegationSignInNeeded.collect({ now, store: none.store } as never)).toHaveLength(
      0,
    );
  });
});

describe("an agent key acts for its owner through Keycloak", () => {
  it("is refused with delegation.unavailable and an Inbox item until the owner signs in, then served", async () => {
    now = new Date("2026-12-17T12:00:00.000Z");
    const posts: URLSearchParams[] = [];
    const fetchStub: typeof fetch = async (_url, init) => {
      posts.push(new URLSearchParams(String(init?.body)));
      return new Response(JSON.stringify({ access_token: fakeToken, expires_in: 300 }), {
        status: 200,
      });
    };
    // the harness's keys are made by "op"; its store is shared with the sessions
    let tokensRef: ReturnType<typeof createSessionSubjectTokens> | undefined;
    const t = await setup178({
      demo: { policy: "all", delegation: { adapter: "keycloak", audience: "tickets" } },
      gateway: {
        delegation: createDelegationBroker({
          clock,
          ports: [
            createKeycloakDelegation({
              url: "https://auth.example.internal/realms/demo",
              clientId: "ip-exchange",
              clientSecretEnv: "KC_SECRET",
              subjectTokens: {
                subjectToken: (id, kind) =>
                  tokensRef?.subjectToken(id, kind) ?? Promise.resolve(null),
              },
              readEnv: () => "secret-value",
              fetch: fetchStub,
              clock,
            }),
          ],
        }),
      },
    });
    tokensRef = createSessionSubjectTokens({
      store: t.store,
      identity: {
        refresh: async () => ({ accessToken: "kc-access-of-owner", expiresInSeconds: 300 }),
      },
      key: KEY,
      clock,
    });
    const call = rpc(1, "tools/call", { name: "echo", arguments: {} });
    const refused = await t.call(call);
    expect(errOf(refused).data.error.code).toBe("delegation.unavailable");
    expect(posts).toHaveLength(0);
    expect(t.demo.received.filter((m) => m.message.method === "tools/call")).toHaveLength(0);
    expect(await delegationSignInNeeded.collect({ now, store: t.store } as never)).toHaveLength(1);
    // the owner ("op") signs in with the refresh token kept
    now = new Date(now.getTime() + 2_000);
    await createSessionManager({
      store: t.store,
      clock,
      publicUrl: "https://app.example.internal",
      tokenKey: KEY,
    }).create(identityOf({ refreshToken: REFRESH }));
    const served = await t.call(call);
    expect(served.status).toBe(200);
    expect(posts[0]?.get("subject_token")).toBe("kc-access-of-owner");
    expect(t.demo.received.at(-1)?.target.headers.Authorization).toBe(`Bearer ${fakeToken}`);
    expect(await delegationSignInNeeded.collect({ now, store: t.store } as never)).toHaveLength(0);
  });
});

describe("IP_OIDC_KEEP_REFRESH_TOKEN configuration", () => {
  const base: Env = {
    IP_PUBLIC_URL: "https://app.example.internal",
    IP_DATABASE_URL: "postgres://ip:ip-db-pass@db.example.internal/ip",
    IP_SESSION_SECRET: "s3cr3t-value-that-is-long-enough-123456",
    IP_OIDC_ISSUER: "https://id.example.internal",
    IP_OIDC_CLIENT_ID: "infra-plane",
    IP_OIDC_CLIENT_SECRET: "client-secret-value",
    IP_OIDC_OPERATOR_GROUP: "ops",
    IP_HYPERVISOR: "fake",
  };
  const problems = (env: Env): string => {
    try {
      loadConfig({ ...base, ...env });
    } catch (err) {
      if (err instanceof ConfigError) return err.problems.join("\n");
      throw err;
    }
    throw new Error("expected ConfigError");
  };
  const doc = "docs/identity/delegation-keycloak.md#operator-sign-in";

  it("is off by default and keeps nothing", () => {
    const c = loadConfig(base);
    expect(c.oidc.keepRefreshToken).toBe(false);
    expect(c.oidc.tokenKeyEnv).toBeNull();
  });

  it("needs a 32-byte key by variable name when on, and refuses the key while off", () => {
    expect(problems({ IP_OIDC_KEEP_REFRESH_TOKEN: "on" })).toContain(
      `IP_SESSION_TOKEN_KEY_ENV: is required when IP_OIDC_KEEP_REFRESH_TOKEN=on`,
    );
    expect(
      problems({ IP_OIDC_KEEP_REFRESH_TOKEN: "on", IP_SESSION_TOKEN_KEY_ENV: "TK" }),
    ).toContain(`TK is not set (see ${doc})`);
    const short = problems({
      IP_OIDC_KEEP_REFRESH_TOKEN: "on",
      IP_SESSION_TOKEN_KEY_ENV: "TK",
      TK: "tooshort",
    });
    expect(short).toContain("must hold 32 random bytes");
    expect(short).not.toContain("tooshort");
    expect(problems({ IP_SESSION_TOKEN_KEY_ENV: "TK" })).toContain(
      'is set but IP_OIDC_KEEP_REFRESH_TOKEN is not "on"',
    );
    const ok = loadConfig({
      ...base,
      IP_OIDC_KEEP_REFRESH_TOKEN: "on",
      IP_SESSION_TOKEN_KEY_ENV: "TK",
      TK: KEY.toString("hex"),
    });
    expect(ok.oidc).toMatchObject({ keepRefreshToken: true, tokenKeyEnv: "TK" });
    expect(JSON.stringify(ok)).not.toContain(KEY.toString("hex"));
  });

  it("the Keycloak adapter needs the refresh token kept", () => {
    expect(
      problems({
        IP_DELEGATION_ADAPTERS: "keycloak",
        IP_DELEGATION_KEYCLOAK_URL: "https://auth.example.internal/realms/demo",
        IP_DELEGATION_KEYCLOAK_CLIENT_ID: "ip-exchange",
        IP_DELEGATION_KEYCLOAK_CLIENT_SECRET_ENV: "KC",
        KC: "secret",
      }),
    ).toContain(
      `IP_OIDC_KEEP_REFRESH_TOKEN: must be "on" when the keycloak delegation adapter is on`,
    );
  });
});
