// The `keycloak` delegation adapter (spec 180 D6, ADR-0135): Keycloak's standard token exchange
// (RFC 8693) turns the operator's own Keycloak access token into a token for one upstream's
// audience. Two modes:
//   `standard`   the operator signed in through Keycloak (which brokers the existing provider); the
//                subject token is their Keycloak access token.
//   `jwt-grant`  the operator signed in with the existing provider; its ID token is first turned
//                into a Keycloak token by the JWT authorization grant (RFC 7523, a Keycloak preview
//                feature since 26.5), then exchanged as above.
// The acting agent is sent as an `actor_token` only when it has its own Keycloak client (a
// configured map); otherwise the upstream sees only the user and the gateway's audit records the
// agent. A token, a client secret or Keycloak's `error_description` never appears in an error.
import { createHash } from "node:crypto";
import {
  type DelegatedToken,
  type DelegationPort,
  type DelegationRequest,
  GatewayError,
  type SubjectTokenPort,
} from "@infra-plane/gateway";

export const KEYCLOAK_MODES = ["standard", "jwt-grant"] as const;
export type KeycloakMode = (typeof KEYCLOAK_MODES)[number];

/** A Keycloak client an agent key authenticates as, for the exchange's `actor_token`. */
export interface AgentClient {
  readonly clientId: string;
  /** The variable holding the client's secret (its NAME). */
  readonly secretEnv: string;
}

export interface KeycloakDelegationOptions {
  /** The realm's base URL, e.g. `https://auth.example.internal/realms/demo`. */
  readonly url: string;
  /** The confidential client that performs the exchange. */
  readonly clientId: string;
  /** The variable holding that client's secret (its NAME). */
  readonly clientSecretEnv: string;
  readonly mode?: KeycloakMode;
  readonly timeoutMs?: number;
  /** Where the operator's own token comes from (spec 180 D7). */
  readonly subjectTokens: SubjectTokenPort;
  /** Agent key id to its own Keycloak client; absent: the actor is not sent. */
  readonly agentClients?: Readonly<Record<string, AgentClient>>;
  readonly readEnv?: (name: string) => string | undefined;
  readonly fetch?: typeof fetch;
  readonly clock?: () => Date;
}

const EXCHANGE = "urn:ietf:params:oauth:grant-type:token-exchange";
const JWT_BEARER = "urn:ietf:params:oauth:grant-type:jwt-bearer";
const ACCESS_TOKEN = "urn:ietf:params:oauth:token-type:access_token";
export const DEFAULT_KEYCLOAK_TIMEOUT_MS = 5000;
/** `error` words that mean "Keycloak said no", as opposed to "something is wrong or down". */
const REFUSALS = new Set(["access_denied", "invalid_grant", "unauthorized_client", "not_allowed"]);

interface TokenReply {
  readonly accessToken: string;
  readonly expiresIn: number | null;
}

const unavailable = (why: string): GatewayError => new GatewayError("delegation.unavailable", why);

/** The `jti` of a JWT access token, read without verifying it (it is our own token, only for the audit id). */
const jtiOf = (token: string): string | null => {
  const part = token.split(".")[1];
  if (!part) return null;
  try {
    const claims = JSON.parse(Buffer.from(part, "base64url").toString("utf8")) as { jti?: unknown };
    return typeof claims.jti === "string" && claims.jti !== "" ? claims.jti : null;
  } catch {
    return null;
  }
};

export const createKeycloakDelegation = (opts: KeycloakDelegationOptions): DelegationPort => {
  const doFetch = opts.fetch ?? fetch;
  const readEnv = opts.readEnv ?? ((n: string) => process.env[n]);
  const clock = opts.clock ?? (() => new Date());
  const mode = opts.mode ?? "standard";
  const endpoint = `${opts.url.replace(/\/+$/, "")}/protocol/openid-connect/token`;
  const timeoutMs = opts.timeoutMs ?? DEFAULT_KEYCLOAK_TIMEOUT_MS;

  /** One POST to the token endpoint; classifies every failure, keeps no body text. */
  const post = async (form: Record<string, string>): Promise<TokenReply> => {
    let res: Response;
    try {
      res = await doFetch(endpoint, {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          accept: "application/json",
        },
        body: new URLSearchParams(form).toString(),
        signal: AbortSignal.timeout(timeoutMs),
        redirect: "error",
      });
    } catch (cause) {
      // The message stays user-facing; the cause (a timeout, a refused connection) is kept for diagnosis.
      throw Object.assign(unavailable("The identity provider did not answer."), { cause });
    }
    let body: Record<string, unknown> = {};
    try {
      const parsed: unknown = await res.json();
      if (parsed !== null && typeof parsed === "object") body = parsed as Record<string, unknown>;
    } catch {
      // not JSON: the status decides
    }
    if (!res.ok) {
      const word = typeof body.error === "string" ? body.error : "";
      if (res.status === 403 || (res.status < 500 && REFUSALS.has(word))) {
        throw new GatewayError(
          "delegation.refused",
          `The identity provider refused a delegated credential${REFUSALS.has(word) ? ` (${word})` : ""}.`,
        );
      }
      throw unavailable(
        `The identity provider answered ${res.status < 500 ? "an error" : "with a failure"}.`,
      );
    }
    const token = body.access_token;
    if (typeof token !== "string" || token === "") {
      throw unavailable("The identity provider returned no token.");
    }
    return {
      accessToken: token,
      expiresIn:
        typeof body.expires_in === "number" && body.expires_in > 0 ? body.expires_in : null,
    };
  };

  const clientAuth = (): Record<string, string> => {
    const secret = readEnv(opts.clientSecretEnv);
    if (secret === undefined || secret === "") {
      throw unavailable(
        `The exchange client's secret variable ${opts.clientSecretEnv} is not set.`,
      );
    }
    return { client_id: opts.clientId, client_secret: secret };
  };

  /** An agent's own Keycloak token (client credentials), when it has a client in the map. */
  const actorToken = async (actorId: string, kind: string): Promise<string | null> => {
    if (kind !== "agent") return null;
    const client = opts.agentClients?.[actorId];
    if (!client) return null;
    const secret = readEnv(client.secretEnv);
    if (secret === undefined || secret === "") {
      throw unavailable(`The agent client's secret variable ${client.secretEnv} is not set.`);
    }
    const t = await post({
      grant_type: "client_credentials",
      client_id: client.clientId,
      client_secret: secret,
    });
    return t.accessToken;
  };

  return {
    adapter: "keycloak",
    async exchange(request: DelegationRequest): Promise<DelegatedToken> {
      const auth = clientAuth();
      let subjectToken = request.subject.token;
      if (subjectToken === undefined) {
        const fetched = await opts.subjectTokens.subjectToken(
          request.subject.id,
          mode === "jwt-grant" ? "id_token" : "access_token",
        );
        if (fetched === null) {
          throw unavailable(
            "The operator has no sign-in the identity provider accepts; they need to sign in again.",
          );
        }
        subjectToken = fetched;
      }
      if (mode === "jwt-grant") {
        // The provider's ID token becomes a Keycloak access token first (RFC 7523).
        const swapped = await post({ grant_type: JWT_BEARER, assertion: subjectToken, ...auth });
        subjectToken = swapped.accessToken;
      }
      const actor = await actorToken(request.actor.id, request.actor.kind);
      const t = await post({
        grant_type: EXCHANGE,
        subject_token: subjectToken,
        subject_token_type: ACCESS_TOKEN,
        requested_token_type: ACCESS_TOKEN,
        audience: request.audience,
        ...(request.scopes.length > 0 ? { scope: request.scopes.join(" ") } : {}),
        ...(actor ? { actor_token: actor, actor_token_type: ACCESS_TOKEN } : {}),
        ...auth,
      });
      // Keycloak decides the token's lifetime; the gateway never keeps one past the asked one.
      const life = Math.min(t.expiresIn ?? request.ttlSeconds, request.ttlSeconds);
      return {
        token: t.accessToken,
        tokenId:
          jtiOf(t.accessToken) ??
          `kc-${createHash("sha256").update(t.accessToken).digest("hex").slice(0, 24)}`,
        expiresAt: new Date(clock().getTime() + life * 1000).toISOString(),
      };
    },
  };
};
