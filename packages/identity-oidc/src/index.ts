// OpenID Connect identity adapter (ADR-0013): authorization-code flow with PKCE, via openid-client 6.
import {
  type IdentityCapabilities,
  type IdentityPort,
  PortError,
  type SignInStart,
} from "@infra-plane/core";
import * as client from "openid-client";

export interface OidcIdentityOptions {
  readonly issuerUrl: string;
  readonly clientId: string;
  readonly clientSecret: string;
  readonly redirectUri: string;
  /** Space-separated scopes. Default "openid profile email groups". */
  readonly scopes?: string;
  /** ID-token claim that lists group names. Default "groups". */
  readonly groupsClaim?: string;
  /** Group whose members are operators. */
  readonly operatorGroup?: string;
  /** Subjects that are operators regardless of group. */
  readonly operatorSubjects?: readonly string[];
  /** Permit http:// issuers. Tests only. */
  readonly allowInsecureHttp?: boolean;
  /**
   * Hand the provider's refresh token to the caller at sign-in and offer `refresh` (spec 180 D7).
   * Off by default: without it no refresh token leaves this adapter.
   */
  readonly keepRefreshToken?: boolean;
}

interface SavedSignIn {
  readonly verifier: string;
  readonly state: string;
  readonly nonce: string;
  readonly returnTo: string;
}

const DEFAULT_SCOPES = "openid profile email groups";

const errorCode = (err: unknown): string | undefined =>
  typeof err === "object" && err !== null && "code" in err && typeof err.code === "string"
    ? err.code
    : undefined;

const parseSaved = (saved: string): SavedSignIn => {
  try {
    const value: unknown = JSON.parse(saved);
    if (typeof value === "object" && value !== null) {
      const { verifier, state, nonce, returnTo } = value as Record<string, unknown>;
      if (
        typeof verifier === "string" &&
        typeof state === "string" &&
        typeof nonce === "string" &&
        typeof returnTo === "string"
      ) {
        return { verifier, state, nonce, returnTo };
      }
    }
  } catch {
    // fall through
  }
  throw new PortError("Forbidden", "sign-in state is missing or malformed");
};

const toGroups = (value: unknown): string[] => {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === "string");
  return [];
};

const nameOf = (claims: Record<string, unknown>): { name?: string } => {
  const name = toStringClaim(claims.name) ?? toStringClaim(claims.preferred_username);
  return name === undefined ? {} : { name };
};

const toStringClaim = (value: unknown): string | undefined =>
  typeof value === "string" && value !== "" ? value : undefined;

export const createOidcIdentity = async (opts: OidcIdentityOptions): Promise<IdentityPort> => {
  const operatorGroup = opts.operatorGroup?.trim() || undefined;
  const operatorSubjects = new Set((opts.operatorSubjects ?? []).filter((s) => s !== ""));
  if (operatorGroup === undefined && operatorSubjects.size === 0) {
    throw new Error(
      "OIDC identity needs an operator group or an operator subject allow-list: " +
        "set IP_OIDC_OPERATOR_GROUP or IP_OIDC_OPERATOR_SUBJECTS",
    );
  }
  const groupsClaim = opts.groupsClaim ?? "groups";
  const scope = opts.scopes ?? DEFAULT_SCOPES;

  let config: client.Configuration;
  try {
    config = await client.discovery(
      new URL(opts.issuerUrl),
      opts.clientId,
      opts.clientSecret,
      undefined,
      opts.allowInsecureHttp ? { execute: [client.allowInsecureRequests] } : undefined,
    );
  } catch (err) {
    throw new PortError("Unreachable", "OIDC discovery failed", { cause: err });
  }
  const metadata = config.serverMetadata();
  const endSession = typeof metadata.end_session_endpoint === "string";
  const claimsSupported = metadata.claims_supported;
  const capabilities: IdentityCapabilities = {
    endSession,
    groupsClaim:
      operatorGroup !== undefined &&
      (claimsSupported === undefined || claimsSupported.includes(groupsClaim)),
  };

  return {
    capabilities: () => capabilities,

    async beginSignIn(returnTo: string): Promise<SignInStart> {
      const verifier = client.randomPKCECodeVerifier();
      const state = client.randomState();
      const nonce = client.randomNonce();
      const url = client.buildAuthorizationUrl(config, {
        redirect_uri: opts.redirectUri,
        scope,
        response_type: "code",
        code_challenge: await client.calculatePKCECodeChallenge(verifier),
        code_challenge_method: "S256",
        state,
        nonce,
      });
      const saved: SavedSignIn = { verifier, state, nonce, returnTo };
      return { redirectUrl: url.toString(), saved: JSON.stringify(saved) };
    },

    async completeSignIn(callbackUrl, saved) {
      const pending = parseSaved(saved);
      let tokens: Awaited<ReturnType<typeof client.authorizationCodeGrant>>;
      try {
        tokens = await client.authorizationCodeGrant(config, callbackUrl, {
          pkceCodeVerifier: pending.verifier,
          expectedState: pending.state,
          expectedNonce: pending.nonce,
          idTokenExpected: true,
        });
      } catch (err) {
        const code = errorCode(err);
        if (code === "OAUTH_TIMEOUT" || code === "OAUTH_REQUEST_ERROR") {
          throw new PortError("Unreachable", "OIDC provider could not be reached");
        }
        // Never echo token contents: only the library's short error code survives.
        throw new PortError("Forbidden", `sign-in refused${code ? ` (${code})` : ""}`);
      }
      const claims = tokens.claims();
      const idToken = tokens.id_token;
      if (!claims || !idToken) throw new PortError("Forbidden", "sign-in refused (no ID token)");
      return {
        subject: claims.sub,
        issuer: claims.iss,
        displayName:
          toStringClaim(claims.name) ??
          toStringClaim(claims.preferred_username) ??
          toStringClaim(claims.email) ??
          claims.sub,
        ...nameOf(claims),
        groups: toGroups(claims[groupsClaim]),
        idToken,
        ...(opts.keepRefreshToken && tokens.refresh_token
          ? { refreshToken: tokens.refresh_token }
          : {}),
      };
    },

    ...(opts.keepRefreshToken
      ? {
          async refresh(refreshToken: string) {
            let tokens: Awaited<ReturnType<typeof client.refreshTokenGrant>>;
            try {
              tokens = await client.refreshTokenGrant(config, refreshToken);
            } catch (err) {
              const code = errorCode(err);
              // The provider answered and said no: an OAuth error code. Anything else (a failed
              // connection is a bare TypeError, a timeout or request error has its own code) is
              // "could not ask".
              if (
                code === undefined ||
                code === "OAUTH_TIMEOUT" ||
                code === "OAUTH_REQUEST_ERROR"
              ) {
                throw new PortError("Unreachable", "OIDC provider could not be reached");
              }
              // Only the library's short error code survives, never a token.
              throw new PortError("Forbidden", `refresh refused (${code})`);
            }
            return {
              accessToken: tokens.access_token,
              ...(tokens.id_token ? { idToken: tokens.id_token } : {}),
              ...(tokens.refresh_token ? { refreshToken: tokens.refresh_token } : {}),
              expiresInSeconds: tokens.expires_in ?? 60,
            };
          },
        }
      : {}),

    isOperator(identity) {
      if (operatorSubjects.has(identity.subject)) return true;
      return operatorGroup !== undefined && identity.groups.includes(operatorGroup);
    },

    async signOutUrl(idTokenHint) {
      if (!endSession) return null;
      return client.buildEndSessionUrl(config, { id_token_hint: idTokenHint }).toString();
    },
  };
};
