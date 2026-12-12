// GitHub App credential broker (spec 115 D2, ADR-0101). Signs a short App JWT (RS256, node:crypto)
// with the App's private key, finds the installation of the repository (or uses the configured
// one), and asks for an installation access token limited to that one repository and the
// permissions the action needs. GitHub fixes the token's lifetime at one hour; revoke ends it early
// (`DELETE /installation/token`). The private key is read from the root-secret port for one call and
// dropped; token values live only in the adapter's own map until revoke and in the IssuedCredential.
// No error message holds a key, a JWT, a token or a response body.
import { createSign, randomBytes } from "node:crypto";
import {
  type CredentialBrokerPort,
  type CredentialRequest,
  createIssuedCredential,
  type IssuedCredential,
  PortError,
  type RootSecretPort,
  type RootSecretRef,
} from "@infra-plane/core";

export const GITHUB_API_URL = "https://api.github.com";
/** GitHub gives an installation token one hour. */
export const GITHUB_TOKEN_LIFETIME_SECONDS = 3600;

export interface GithubAppBrokerOptions {
  /** API root. Default the public API; GitHub Enterprise is `https://<host>/api/v3`. */
  readonly apiUrl?: string;
  /** The App's id (a number, or the client id). Not a secret. */
  readonly appId: string;
  /** The installation to use; absent: found from the repository. */
  readonly installationId?: string;
  /** Where the App's private key (PEM) comes from. */
  readonly root: RootSecretPort;
  readonly rootRef: RootSecretRef;
  /** Test seam: replaces the global fetch. */
  readonly fetch?: typeof fetch;
  readonly clock?: () => Date;
}

const REPO = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/;
const PERMISSION_NAME = /^[a-z_]{1,50}$/;

const b64url = (input: Buffer | string): string => Buffer.from(input).toString("base64url");

/** The App JWT: RS256, issued a minute in the past to allow clock skew, valid nine minutes. */
export const signAppJwt = (appId: string, privateKeyPem: string, now: Date): string => {
  const iat = Math.floor(now.getTime() / 1000) - 60;
  const head = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const body = b64url(JSON.stringify({ iat, exp: iat + 600 - 60, iss: appId }));
  let signature: Buffer;
  try {
    signature = createSign("RSA-SHA256").update(`${head}.${body}`).sign(privateKeyPem);
  } catch {
    throw new PortError("Invalid", "the GitHub App private key cannot sign");
  }
  return `${head}.${body}.${b64url(signature)}`;
};

export const createGithubAppBroker = (opts: GithubAppBrokerOptions): CredentialBrokerPort => {
  const base = (opts.apiUrl ?? GITHUB_API_URL).replace(/\/+$/, "");
  const doFetch = opts.fetch ?? fetch;
  const clock = opts.clock ?? (() => new Date());
  /** Issued tokens by credential id, kept to revoke. Lost on restart: the token then lapses by itself. */
  const tokens = new Map<string, string>();

  const send = async (
    method: "GET" | "POST" | "DELETE",
    path: string,
    bearer: string,
    body: unknown,
    deadline: Date,
  ): Promise<{ status: number; json: unknown }> => {
    const ms = deadline.getTime() - Date.now();
    if (ms <= 0) throw new PortError("Unreachable", "github call past its deadline");
    let res: Response;
    try {
      res = await doFetch(`${base}${path}`, {
        method,
        headers: {
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          "User-Agent": "infra-plane",
          Authorization: `Bearer ${bearer}`,
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(ms),
      });
    } catch {
      throw new PortError("Unreachable", "github is unreachable");
    }
    let text = "";
    try {
      text = await res.text();
    } catch {
      throw new PortError("Unreachable", "github reply was cut off");
    }
    let json: unknown = null;
    if (text !== "") {
      try {
        json = JSON.parse(text);
      } catch {
        if (res.ok) throw new PortError("Invalid", "github returned an unreadable reply");
      }
    }
    return { status: res.status, json };
  };

  const refuse = (status: number, what: string): PortError => {
    if (status === 401 || status === 403) {
      return new PortError("Forbidden", `github refused the App credential (${what})`);
    }
    if (status === 404) return new PortError("NotFound", `github has no ${what}`);
    if (status === 422) return new PortError("Invalid", `github refused the ${what}`);
    return new PortError("Unreachable", `github answered status ${status} for the ${what}`);
  };

  const idOf = (json: unknown): string | null => {
    const id = (json as { id?: unknown } | null)?.id;
    return typeof id === "number" || (typeof id === "string" && id !== "") ? String(id) : null;
  };

  return {
    name: "github-app",
    kind: "github",
    capabilities: () => ({ mints: true, maxTtlSeconds: GITHUB_TOKEN_LIFETIME_SECONDS }),

    async issue(req: CredentialRequest, deadline: Date): Promise<IssuedCredential> {
      if (deadline.getTime() <= Date.now()) {
        throw new PortError("Unreachable", "credential issue past its deadline");
      }
      if (req.target.kind !== "github") {
        throw new PortError("Invalid", "the GitHub App broker serves only github credentials");
      }
      const { repo, permissions } = req.target;
      if (!REPO.test(repo)) throw new PortError("Invalid", "the repository must be owner/name");
      const names = Object.keys(permissions);
      if (names.length === 0 || !names.every((n) => PERMISSION_NAME.test(n))) {
        throw new PortError("Invalid", "a credential needs valid permission names");
      }
      const name = repo.slice(repo.indexOf("/") + 1);
      const jwt = signAppJwt(opts.appId, await opts.root.read(opts.rootRef, deadline), clock());

      let installation = opts.installationId;
      if (installation === undefined) {
        const found = await send("GET", `/repos/${repo}/installation`, jwt, undefined, deadline);
        if (found.status < 200 || found.status >= 300) throw refuse(found.status, "installation");
        const id = idOf(found.json);
        if (id === null) throw new PortError("Invalid", "github returned no installation id");
        installation = id;
      }
      const res = await send(
        "POST",
        `/app/installations/${encodeURIComponent(installation)}/access_tokens`,
        jwt,
        { repositories: [name], permissions },
        deadline,
      );
      if (res.status < 200 || res.status >= 300) throw refuse(res.status, "installation token");
      const out = res.json as { token?: unknown; expires_at?: unknown } | null;
      const token = out?.token;
      const expires = typeof out?.expires_at === "string" ? Date.parse(out.expires_at) : Number.NaN;
      if (typeof token !== "string" || token === "" || Number.isNaN(expires)) {
        throw new PortError("Invalid", "github returned an unexpected installation token reply");
      }
      const id = `ghapp-${randomBytes(6).toString("hex")}`;
      tokens.set(id, token);
      return createIssuedCredential({ id, kind: "github", expiresAt: new Date(expires) }, token);
    },

    async revoke(id: string, deadline: Date): Promise<void> {
      if (deadline.getTime() <= Date.now()) {
        throw new PortError("Unreachable", "credential revoke past its deadline");
      }
      const token = tokens.get(id);
      // Unknown here (the process restarted, or it was revoked): it lapses within the hour.
      if (token === undefined) return;
      const res = await send("DELETE", "/installation/token", token, undefined, deadline);
      // 204 ended it; 401 means it already ended.
      if (res.status === 204 || res.status === 401) {
        tokens.delete(id);
        return;
      }
      throw refuse(res.status, "token revoke");
    },
  };
};
