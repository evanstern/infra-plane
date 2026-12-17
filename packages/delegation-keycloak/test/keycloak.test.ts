import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { DelegationRequest, SubjectTokenPort } from "@infra-plane/gateway";
import { delegationContract } from "@infra-plane/gateway/test/contract";
import { afterEach, describe, expect, it } from "vitest";
import { createKeycloakDelegation, type KeycloakMode } from "../src/index.js";

const NOW = new Date("2026-12-17T12:00:00.000Z");
const CLIENT_ID = "ip-exchange";
const CLIENT_SECRET = "exchange-client-secret-777";
const AGENT_SECRET = "agent-client-secret-888";
const KC_SUBJECT = "operator-keycloak-access-token-111";
const IDP_ID_TOKEN = "provider-id-token-222";

const request: DelegationRequest = {
  subject: { kind: "operator", id: "op-1" },
  actor: { kind: "agent", id: "key-1" },
  audience: "tickets",
  scopes: ["read", "write"],
  ttlSeconds: 300,
};

type Behaviour = "ok" | "deny" | "fail" | "garbage" | "slow";

/** A local stand-in for Keycloak's token endpoint; records the form of every POST. */
const startKeycloak = async () => {
  const seen: { form: Record<string, string>; path: string }[] = [];
  let behaviour: Behaviour = "ok";
  let serial = 0;
  const server: Server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => {
      raw += c;
    });
    req.on("end", () => {
      const form = Object.fromEntries(new URLSearchParams(raw));
      seen.push({ form, path: req.url ?? "" });
      const json = (status: number, v: unknown) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify(v));
      };
      if (req.url !== "/realms/demo/protocol/openid-connect/token") return json(404, {});
      if (behaviour === "slow") return; // never answers: the adapter's timeout decides
      if (behaviour === "deny") {
        return json(403, {
          error: "access_denied",
          error_description: `no for ${form.subject_token}`,
        });
      }
      if (behaviour === "fail") return json(503, { error: "temporarily_unavailable" });
      if (behaviour === "garbage") {
        res.writeHead(200, { "content-type": "text/html" });
        return res.end("<html>oops</html>");
      }
      if (form.client_secret !== CLIENT_SECRET && form.client_secret !== AGENT_SECRET) {
        return json(401, { error: "invalid_client" });
      }
      serial += 1;
      const jwt = (claims: Record<string, unknown>) =>
        `${Buffer.from("{}").toString("base64url")}.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.sig`;
      switch (form.grant_type) {
        case "urn:ietf:params:oauth:grant-type:jwt-bearer":
          if (form.assertion !== IDP_ID_TOKEN) return json(400, { error: "invalid_grant" });
          return json(200, { access_token: KC_SUBJECT, expires_in: 60 });
        case "client_credentials":
          return json(200, { access_token: `agent-token-${serial}`, expires_in: 60 });
        case "urn:ietf:params:oauth:grant-type:token-exchange":
          if (form.subject_token !== KC_SUBJECT) return json(400, { error: "invalid_grant" });
          return json(200, {
            access_token: jwt({ jti: `kc-jti-${serial}`, aud: form.audience, serial }),
            expires_in: 3600,
            token_type: "Bearer",
          });
        default:
          return json(400, { error: "unsupported_grant_type" });
      }
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/realms/demo`;
  return {
    base,
    seen,
    setBehaviour: (b: Behaviour) => {
      behaviour = b;
    },
    close: () =>
      new Promise<void>((r) => {
        server.closeAllConnections();
        server.close(() => r());
      }),
  };
};

const subjects = (mode: KeycloakMode): SubjectTokenPort => ({
  subjectToken: async (operatorId, kind) => {
    if (operatorId !== "op-1") return null;
    return kind === (mode === "jwt-grant" ? "id_token" : "access_token")
      ? mode === "jwt-grant"
        ? IDP_ID_TOKEN
        : KC_SUBJECT
      : null;
  },
});

const env = (n: string): string | undefined => ({ KC_SECRET: CLIENT_SECRET, AGENT_SECRET })[n];

const make = async (
  mode: KeycloakMode,
  extra: { agentClients?: boolean; timeoutMs?: number } = {},
) => {
  const kc = await startKeycloak();
  const port = createKeycloakDelegation({
    url: kc.base,
    clientId: CLIENT_ID,
    clientSecretEnv: "KC_SECRET",
    mode,
    subjectTokens: subjects(mode),
    readEnv: env,
    clock: () => NOW,
    ...(extra.timeoutMs ? { timeoutMs: extra.timeoutMs } : {}),
    ...(extra.agentClients
      ? { agentClients: { "key-1": { clientId: "agent-one", secretEnv: "AGENT_SECRET" } } }
      : {}),
  });
  return { kc, port };
};

for (const mode of ["standard", "jwt-grant"] as const) {
  delegationContract(`keycloak (${mode})`, async () => {
    // The deadline applies to every request, not only the "slow" case: the first fetch of a process
    // is cold, and on a starved CI runner it can take longer than a few hundred ms. 200 ms made the
    // happy path flake with "did not answer" (an aborted fetch); this is long enough that only the
    // endpoint that never answers can hit it.
    const { kc, port } = await make(mode, { timeoutMs: 2000 });
    return {
      port,
      request,
      now: () => NOW,
      secrets: [KC_SUBJECT, IDP_ID_TOKEN, CLIENT_SECRET, AGENT_SECRET],
      failures: [
        {
          name: "an operator with no sign-in",
          arrange: async () => {},
          request: { ...request, subject: { kind: "operator", id: "op-unknown" } },
          code: "delegation.unavailable",
        },
        {
          name: "Keycloak says no",
          arrange: async () => kc.setBehaviour("deny"),
          request,
          code: "delegation.refused",
        },
        {
          name: "Keycloak fails",
          arrange: async () => kc.setBehaviour("fail"),
          request,
          code: "delegation.unavailable",
        },
        {
          name: "Keycloak answers something that is not a token",
          arrange: async () => kc.setBehaviour("garbage"),
          request,
          code: "delegation.unavailable",
        },
        {
          name: "Keycloak does not answer in time",
          arrange: async () => kc.setBehaviour("slow"),
          request,
          code: "delegation.unavailable",
        },
      ],
      cleanup: kc.close,
    };
  });
}

const open: { close: () => Promise<void> }[] = [];
afterEach(async () => {
  for (const s of open.splice(0)) await s.close();
});

describe("keycloak delegation", () => {
  it("standard mode: one exchange with the subject token, audience, scope and the client", async () => {
    const { kc, port } = await make("standard");
    open.push(kc);
    const t = await port.exchange(request);
    expect(kc.seen).toHaveLength(1);
    expect(kc.seen[0]?.form).toEqual({
      grant_type: "urn:ietf:params:oauth:grant-type:token-exchange",
      subject_token: KC_SUBJECT,
      subject_token_type: "urn:ietf:params:oauth:token-type:access_token",
      requested_token_type: "urn:ietf:params:oauth:token-type:access_token",
      audience: "tickets",
      scope: "read write",
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET,
    });
    expect(t.tokenId).toBe("kc-jti-1");
    // Keycloak said 3600 s; the gateway keeps it for the asked 300 s at most
    expect(t.expiresAt).toBe("2026-12-17T12:05:00.000Z");
  });

  it("jwt-grant mode: the provider's ID token is swapped first, then exchanged", async () => {
    const { kc, port } = await make("jwt-grant");
    open.push(kc);
    await port.exchange(request);
    expect(kc.seen.map((s) => s.form.grant_type)).toEqual([
      "urn:ietf:params:oauth:grant-type:jwt-bearer",
      "urn:ietf:params:oauth:grant-type:token-exchange",
    ]);
    expect(kc.seen[0]?.form).toMatchObject({ assertion: IDP_ID_TOKEN, client_id: CLIENT_ID });
    expect(kc.seen[1]?.form.subject_token).toBe(KC_SUBJECT);
  });

  it("sends an actor_token only for an agent with its own Keycloak client", async () => {
    const withMap = await make("standard", { agentClients: true });
    open.push(withMap.kc);
    await withMap.port.exchange(request);
    expect(withMap.kc.seen.map((s) => s.form.grant_type)).toEqual([
      "client_credentials",
      "urn:ietf:params:oauth:grant-type:token-exchange",
    ]);
    expect(withMap.kc.seen[0]?.form).toMatchObject({
      client_id: "agent-one",
      client_secret: AGENT_SECRET,
    });
    expect(withMap.kc.seen[1]?.form).toMatchObject({
      actor_token: "agent-token-1",
      actor_token_type: "urn:ietf:params:oauth:token-type:access_token",
    });
    // another agent, or an operator acting for themselves, has no client: no actor_token
    await withMap.port.exchange({ ...request, actor: { kind: "agent", id: "key-2" } });
    await withMap.port.exchange({ ...request, actor: { kind: "operator", id: "op-1" } });
    const last = withMap.kc.seen.slice(-2);
    expect(last.every((s) => s.form.actor_token === undefined)).toBe(true);
  });

  it("uses the operator's own token when the request carries one, and asks no one", async () => {
    const { kc, port } = await make("standard");
    open.push(kc);
    await port.exchange({ ...request, subject: { ...request.subject, token: KC_SUBJECT } });
    expect(kc.seen[0]?.form.subject_token).toBe(KC_SUBJECT);
  });

  it("falls back to a hashed id when the token is not a JWT", async () => {
    const kc = await startKeycloak();
    open.push(kc);
    const port = createKeycloakDelegation({
      url: kc.base,
      clientId: CLIENT_ID,
      clientSecretEnv: "KC_SECRET",
      subjectTokens: subjects("standard"),
      readEnv: env,
      clock: () => NOW,
      fetch: async () =>
        new Response(JSON.stringify({ access_token: "opaque-token-value", expires_in: 60 }), {
          status: 200,
        }),
    });
    const t = await port.exchange(request);
    expect(t.tokenId).toMatch(/^kc-[0-9a-f]{24}$/);
    expect(t.tokenId).not.toContain("opaque");
    expect(t.expiresAt).toBe("2026-12-17T12:01:00.000Z");
  });

  it("is unavailable, naming the variable only, when the client's secret is not set", async () => {
    const { kc, port } = await make("standard");
    open.push(kc);
    const noSecret = createKeycloakDelegation({
      url: kc.base,
      clientId: CLIENT_ID,
      clientSecretEnv: "MISSING_SECRET",
      subjectTokens: subjects("standard"),
      readEnv: env,
    });
    await expect(noSecret.exchange(request)).rejects.toMatchObject({
      code: "delegation.unavailable",
      message: expect.stringContaining("MISSING_SECRET"),
    });
    expect(kc.seen).toHaveLength(0);
    void port;
  });

  it("never echoes Keycloak's error_description, which can carry a token", async () => {
    const { kc, port } = await make("standard");
    open.push(kc);
    kc.setBehaviour("deny");
    const err = await port.exchange(request).catch((e) => e);
    expect(err.code).toBe("delegation.refused");
    expect(err.message).not.toContain(KC_SUBJECT);
    expect(err.message).toContain("access_denied");
  });
});
