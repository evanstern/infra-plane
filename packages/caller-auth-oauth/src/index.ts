// The `oauth` gateway caller-auth adapter (spec 180 D1, ADR-0135): validates a bearer JWT access
// token against the configured issuer's JWKS (signature, `iss`, `aud`, `exp`, `nbf`, 60 s skew) and
// maps it to a caller. The JWT code lives here, not in the gateway (ADR-0127): the gateway sees only
// the port. The JWKS is cached and refetched on an unknown `kid`, at most once a minute. A token,
// a key or a claim value other than the ones mapped never appears in a result or an error.
import type {
  GatewayAuthContext,
  GatewayAuthResult,
  GatewayCallerAuthPort,
} from "@infra-plane/gateway";
import { createRemoteJWKSet, customFetch, type JWTPayload, jwtVerify } from "jose";

export interface OAuthCallerAuthOptions {
  /** The issuer (`iss`) a token must carry; also the base of OIDC discovery. */
  readonly issuer: string;
  /** The gateway's resource URL; a token's `aud` must name it (or the endpoint's own URL). */
  readonly audience: string;
  /** Where the issuer's keys are; absent: read `jwks_uri` from the issuer's discovery document. */
  readonly jwksUrl?: string | undefined;
  /** The claim listing reachable upstreams (list or space-separated). Default `mcp_upstreams`. */
  readonly upstreamsClaim?: string | undefined;
  readonly fetch?: typeof fetch;
  readonly clock?: () => Date;
  /** Seconds of clock skew allowed on `exp` and `nbf`. Default 60. */
  readonly clockSkewSeconds?: number;
}

export const DEFAULT_UPSTREAMS_CLAIM = "mcp_upstreams";
/** The shortest time between two refetches of the keys after an unknown `kid` (spec 180 D1). */
export const JWKS_REFETCH_MS = 60_000;

const BEARER = /^Bearer\s+(\S+)\s*$/i;
const ALGORITHMS = [
  "RS256",
  "RS384",
  "RS512",
  "PS256",
  "PS384",
  "PS512",
  "ES256",
  "ES384",
  "ES512",
  "EdDSA",
];

/** A claim read as a list: a JSON array of strings, or a space-separated string. */
export const claimList = (value: unknown): string[] => {
  if (Array.isArray(value)) {
    return value.filter((v): v is string => typeof v === "string" && v !== "");
  }
  if (typeof value === "string") return value.split(/\s+/).filter((v) => v !== "");
  return [];
};

export const createOAuthCallerAuth = (opts: OAuthCallerAuthOptions): GatewayCallerAuthPort => {
  const doFetch = opts.fetch ?? fetch;
  const claim = opts.upstreamsClaim ?? DEFAULT_UPSTREAMS_CLAIM;
  const issuer = opts.issuer;
  let keys: ReturnType<typeof createRemoteJWKSet> | undefined;
  let discovering: Promise<string> | undefined;

  const jwksUri = async (): Promise<string> => {
    if (opts.jwksUrl) return opts.jwksUrl;
    discovering ??= (async () => {
      const res = await doFetch(`${issuer.replace(/\/+$/, "")}/.well-known/openid-configuration`, {
        headers: { accept: "application/json" },
      });
      if (!res.ok) throw new Error("discovery failed");
      const doc = (await res.json()) as { jwks_uri?: unknown };
      if (typeof doc.jwks_uri !== "string") throw new Error("discovery has no jwks_uri");
      return doc.jwks_uri;
    })().catch((err) => {
      discovering = undefined; // try again on the next call
      throw err;
    });
    return discovering;
  };

  const getKeys = async () => {
    if (keys) return keys;
    const url = await jwksUri();
    keys = createRemoteJWKSet(new URL(url), {
      cooldownDuration: JWKS_REFETCH_MS,
      cacheMaxAge: 10 * 60_000,
      [customFetch]: async (u, o) =>
        doFetch(u, { headers: o.headers, method: "GET", redirect: o.redirect }),
    });
    return keys;
  };

  return {
    kind: "oauth",
    async authenticate(
      authorization: string | undefined,
      context?: GatewayAuthContext,
    ): Promise<GatewayAuthResult> {
      if (authorization === undefined || authorization.trim() === "") {
        return { ok: false, reason: "missing" };
      }
      const token = BEARER.exec(authorization)?.[1];
      if (!token) return { ok: false, reason: "invalid" };
      let payload: JWTPayload;
      try {
        const verified = await jwtVerify(token, await getKeys(), {
          issuer,
          audience: context?.resource ? [opts.audience, context.resource] : opts.audience,
          algorithms: ALGORITHMS,
          clockTolerance: opts.clockSkewSeconds ?? 60,
          requiredClaims: ["exp", "sub"],
          ...(opts.clock ? { currentDate: opts.clock() } : {}),
        });
        payload = verified.payload;
      } catch {
        // Every failure (bad signature, wrong issuer or audience, expired, unreachable keys) is the
        // same answer; the reason is not told to the caller, and no part of the token is kept.
        return { ok: false, reason: "invalid" };
      }
      const sub = payload.sub;
      if (typeof sub !== "string" || sub === "") return { ok: false, reason: "invalid" };
      const azp = typeof payload.azp === "string" && payload.azp !== "" ? payload.azp : null;
      return {
        ok: true,
        caller: {
          id: `oauth:${sub}`,
          name: azp ? `OAuth client ${azp}` : `OAuth ${sub}`,
          upstreams: claimList(payload[claim]),
          via: "oauth",
          subject: sub,
        },
      };
    },
  };
};
