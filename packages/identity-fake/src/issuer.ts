// A minimal, hand-written OpenID Connect provider for tests and the demo stack (R9).
// It speaks real OIDC (discovery, JWKS, authorization-code + PKCE S256, RS256 ID tokens,
// RP-initiated logout) but has no UI: /authorize picks a fixed user from `login_hint`.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { exportJWK, generateKeyPair, type JWK, SignJWT } from "jose";

export interface FakeUser {
  readonly sub: string;
  readonly email: string;
  readonly name: string;
  readonly groups: readonly string[];
}

export const FAKE_OPERATOR_GROUP = "infra-plane-operators";

/** Fixed test users, selected by `login_hint` (the email address). */
export const FAKE_USERS: Readonly<Record<string, FakeUser>> = {
  "operator@example.internal": {
    sub: "fake-operator",
    email: "operator@example.internal",
    name: "Fake Operator",
    groups: [FAKE_OPERATOR_GROUP],
  },
  "viewer@example.internal": {
    sub: "fake-viewer",
    email: "viewer@example.internal",
    name: "Fake Viewer",
    groups: [],
  },
  // The demo's scoped operator (spec 113 D14): admitted by a role binding, not by a group.
  "media@example.internal": {
    sub: "fake-media",
    email: "media@example.internal",
    name: "Fake Media Operator",
    groups: [],
  },
  // The demo's household member (spec 133): admitted by a `household` binding, sees /status only.
  "household@example.internal": {
    sub: "fake-household",
    email: "household@example.internal",
    name: "Fake Household Member",
    groups: [],
  },
  "outsider@example.internal": {
    sub: "fake-outsider",
    email: "outsider@example.internal",
    name: "Fake Outsider",
    groups: ["other-group"],
  },
};

export interface FakeIssuerClient {
  readonly clientId: string;
  readonly clientSecret: string;
  readonly redirectUris: readonly string[];
  readonly postLogoutRedirectUris?: readonly string[];
}

export interface FakeIssuerOptions {
  readonly port?: number;
  /** Interface to bind. Default 127.0.0.1. */
  readonly host?: string;
  /** Public issuer URL when it differs from http://<host>:<port> (for example behind a proxy). */
  readonly issuerUrl?: string;
  readonly clients: readonly FakeIssuerClient[];
  /** User chosen when /authorize carries no login_hint. Unset means a missing hint is an error. */
  readonly defaultLoginHint?: string;
  /**
   * Enables the `fake_mode` authorize parameter, which mints a faulty ID token:
   * `expired`, `wrong_audience` or `wrong_nonce`. Off by default.
   */
  readonly testHooks?: boolean;
  /**
   * Issues a rotating refresh token with each authorization-code answer and accepts
   * `grant_type=refresh_token` (spec 180 D7). Off by default: the token answer is unchanged.
   */
  readonly refreshTokens?: boolean;
}

export interface FakeIssuer {
  readonly issuer: string;
  readonly port: number;
  /** Ends every refresh token, as a provider that revoked the session would (tests). */
  revokeRefreshTokens(): void;
  close(): Promise<void>;
}

type FakeMode = "expired" | "wrong_audience" | "wrong_nonce";
const fakeModes: readonly string[] = ["expired", "wrong_audience", "wrong_nonce"];

interface PendingCode {
  readonly clientId: string;
  readonly redirectUri: string;
  readonly challenge: string;
  readonly user: FakeUser;
  readonly nonce: string | undefined;
  readonly mode: FakeMode | undefined;
  readonly expiresAt: number;
}

const ID_TOKEN_TTL_SECONDS = 300;
const CODE_TTL_MS = 60_000;

const sendJson = (res: ServerResponse, status: number, body: unknown, headers = {}): void => {
  res.writeHead(status, {
    "content-type": "application/json",
    "cache-control": "no-store",
    ...headers,
  });
  res.end(JSON.stringify(body));
};

const sendError = (res: ServerResponse, status: number, error: string, description: string): void =>
  sendJson(res, status, { error, error_description: description });

const readBody = async (req: IncomingMessage): Promise<string> => {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8");
};

const safeEqual = (a: string, b: string): boolean => {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
};

const s256 = (verifier: string): string =>
  createHash("sha256").update(verifier).digest("base64url");

export const startFakeIssuer = async (options: FakeIssuerOptions): Promise<FakeIssuer> => {
  const host = options.host ?? "127.0.0.1";
  const clients = new Map(options.clients.map((client) => [client.clientId, client]));
  const codes = new Map<string, PendingCode>();
  /** Live refresh tokens: each is used once and replaced (rotation). */
  const refreshes = new Map<string, { clientId: string; pending: PendingCode }>();
  const { publicKey, privateKey } = await generateKeyPair("RS256", { extractable: true });
  const kid = randomBytes(8).toString("hex");
  const jwk: JWK = { ...(await exportJWK(publicKey)), kid, use: "sig", alg: "RS256" };

  let issuer = "";

  const mintIdToken = async (
    pending: PendingCode,
    audience: string,
    nonce: string | undefined,
  ): Promise<string> => {
    const now = Math.floor(Date.now() / 1000);
    const expired = pending.mode === "expired";
    const claims: Record<string, unknown> = {
      email: pending.user.email,
      name: pending.user.name,
      groups: [...pending.user.groups],
    };
    if (nonce !== undefined) claims.nonce = nonce;
    return new SignJWT(claims)
      .setProtectedHeader({ alg: "RS256", kid, typ: "JWT" })
      .setIssuer(issuer)
      .setAudience(pending.mode === "wrong_audience" ? "some-other-client" : audience)
      .setSubject(pending.user.sub)
      .setIssuedAt(expired ? now - 7200 : now)
      .setExpirationTime(expired ? now - 3600 : now + ID_TOKEN_TTL_SECONDS)
      .sign(privateKey);
  };

  const discovery = (): Record<string, unknown> => ({
    issuer,
    authorization_endpoint: `${issuer}/authorize`,
    token_endpoint: `${issuer}/token`,
    jwks_uri: `${issuer}/jwks`,
    end_session_endpoint: `${issuer}/end_session`,
    response_types_supported: ["code"],
    response_modes_supported: ["query"],
    grant_types_supported: options.refreshTokens
      ? ["authorization_code", "refresh_token"]
      : ["authorization_code"],
    subject_types_supported: ["public"],
    id_token_signing_alg_values_supported: ["RS256"],
    token_endpoint_auth_methods_supported: ["client_secret_basic", "client_secret_post"],
    code_challenge_methods_supported: ["S256"],
    scopes_supported: ["openid", "profile", "email", "groups"],
    claims_supported: ["sub", "iss", "aud", "exp", "iat", "nonce", "email", "name", "groups"],
  });

  const authorize = (url: URL, res: ServerResponse) => {
    const q = url.searchParams;
    const client = clients.get(q.get("client_id") ?? "");
    const redirectUri = q.get("redirect_uri") ?? "";
    // Never redirect to an unregistered URI: report the error directly.
    if (!client?.redirectUris.includes(redirectUri)) {
      return sendError(res, 400, "invalid_request", "unknown client_id or redirect_uri");
    }
    const target = new URL(redirectUri);
    const state = q.get("state");
    const fail = (error: string, description: string) => {
      target.searchParams.set("error", error);
      target.searchParams.set("error_description", description);
      if (state !== null) target.searchParams.set("state", state);
      res.writeHead(302, { location: target.toString(), "cache-control": "no-store" }).end();
    };

    if (q.get("response_type") !== "code") {
      return fail("unsupported_response_type", "only response_type=code is supported");
    }
    const challenge = q.get("code_challenge");
    if (!challenge || q.get("code_challenge_method") !== "S256") {
      return fail("invalid_request", "PKCE with code_challenge_method=S256 is required");
    }
    const hint = q.get("login_hint") ?? options.defaultLoginHint ?? "";
    const user = FAKE_USERS[hint];
    if (!user) return fail("access_denied", "unknown login_hint");

    const requestedMode = options.testHooks ? q.get("fake_mode") : null;
    const mode = fakeModes.includes(requestedMode ?? "") ? (requestedMode as FakeMode) : undefined;

    const code = randomBytes(24).toString("base64url");
    codes.set(code, {
      clientId: client.clientId,
      redirectUri,
      challenge,
      user,
      nonce: q.get("nonce") ?? undefined,
      mode,
      expiresAt: Date.now() + CODE_TTL_MS,
    });
    target.searchParams.set("code", code);
    if (state !== null) target.searchParams.set("state", state);
    res.writeHead(302, { location: target.toString(), "cache-control": "no-store" }).end();
  };

  const authenticateClient = (
    req: IncomingMessage,
    form: URLSearchParams,
  ): FakeIssuerClient | undefined => {
    let id = form.get("client_id") ?? "";
    let secret = form.get("client_secret");
    const header = req.headers.authorization;
    if (header?.startsWith("Basic ")) {
      const decoded = Buffer.from(header.slice(6), "base64").toString("utf8");
      const sep = decoded.indexOf(":");
      if (sep < 0) return undefined;
      id = decodeURIComponent(decoded.slice(0, sep).replace(/\+/g, " "));
      secret = decodeURIComponent(decoded.slice(sep + 1).replace(/\+/g, " "));
    }
    const client = clients.get(id);
    if (!client || secret === null || !safeEqual(secret, client.clientSecret)) return undefined;
    return client;
  };

  const token = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const form = new URLSearchParams(await readBody(req));
    const client = authenticateClient(req, form);
    if (!client) return sendError(res, 401, "invalid_client", "client authentication failed");
    if (options.refreshTokens && form.get("grant_type") === "refresh_token") {
      const presented = form.get("refresh_token") ?? "";
      const held = refreshes.get(presented);
      refreshes.delete(presented); // rotation: single use
      if (!held || held.clientId !== client.clientId) {
        return sendError(res, 400, "invalid_grant", "refresh token is invalid or already used");
      }
      const next = randomBytes(24).toString("base64url");
      refreshes.set(next, held);
      return sendJson(res, 200, {
        access_token: randomBytes(24).toString("base64url"),
        token_type: "Bearer",
        expires_in: ID_TOKEN_TTL_SECONDS,
        id_token: await mintIdToken(held.pending, client.clientId, undefined),
        refresh_token: next,
      });
    }
    if (form.get("grant_type") !== "authorization_code") {
      return sendError(res, 400, "unsupported_grant_type", "only authorization_code is supported");
    }
    const code = form.get("code") ?? "";
    const pending = codes.get(code);
    codes.delete(code); // single use, even when validation below fails
    if (
      !pending ||
      pending.expiresAt < Date.now() ||
      pending.clientId !== client.clientId ||
      pending.redirectUri !== form.get("redirect_uri")
    ) {
      return sendError(res, 400, "invalid_grant", "code is invalid, expired or already used");
    }
    const verifier = form.get("code_verifier") ?? "";
    if (!verifier || !safeEqual(s256(verifier), pending.challenge)) {
      return sendError(res, 400, "invalid_grant", "PKCE verification failed");
    }
    const nonce = pending.mode === "wrong_nonce" ? "unexpected-nonce" : pending.nonce;
    let refreshToken: string | undefined;
    if (options.refreshTokens) {
      refreshToken = randomBytes(24).toString("base64url");
      refreshes.set(refreshToken, { clientId: client.clientId, pending });
    }
    sendJson(res, 200, {
      access_token: randomBytes(24).toString("base64url"),
      token_type: "Bearer",
      expires_in: ID_TOKEN_TTL_SECONDS,
      id_token: await mintIdToken(pending, client.clientId, nonce),
      ...(refreshToken ? { refresh_token: refreshToken } : {}),
    });
  };

  const endSession = (url: URL, res: ServerResponse): void => {
    const target = url.searchParams.get("post_logout_redirect_uri");
    const allowed = [...clients.values()].some((c) =>
      c.postLogoutRedirectUris?.includes(target ?? ""),
    );
    if (target && allowed) {
      const back = new URL(target);
      const state = url.searchParams.get("state");
      if (state !== null) back.searchParams.set("state", state);
      res.writeHead(302, { location: back.toString() }).end();
      return;
    }
    res.writeHead(200, { "content-type": "text/plain" }).end("signed out");
  };

  const handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const url = new URL(req.url ?? "/", issuer);
    const method = req.method ?? "GET";
    if (method === "GET" && url.pathname === "/.well-known/openid-configuration") {
      return sendJson(res, 200, discovery());
    }
    if (method === "GET" && url.pathname === "/jwks") return sendJson(res, 200, { keys: [jwk] });
    if (method === "GET" && url.pathname === "/authorize") return authorize(url, res);
    if (method === "POST" && url.pathname === "/token") return token(req, res);
    if (method === "GET" && url.pathname === "/end_session") return endSession(url, res);
    sendError(res, 404, "not_found", "no such endpoint");
  };

  const server: Server = createServer((req, res) => {
    handle(req, res).catch(() => {
      if (!res.headersSent) sendError(res, 500, "server_error", "unexpected failure");
      else res.end();
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port ?? 0, host, () => resolve());
  });
  const port = (server.address() as AddressInfo).port;
  issuer = (
    options.issuerUrl ?? `http://${host === "0.0.0.0" ? "127.0.0.1" : host}:${port}`
  ).replace(/\/$/, "");

  return {
    issuer,
    port,
    revokeRefreshTokens: () => refreshes.clear(),
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
        server.closeAllConnections();
      }),
  };
};
