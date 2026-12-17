// A caller-auth chain (spec 180 D1): several adapters behind the one port, told apart by the shape
// of the bearer credential, so each credential is checked by exactly one adapter and a refusal by
// one never reaches another. Agent keys keep their `ipk_` prefix; an OAuth access token is a JWT.
import type {
  GatewayAuthContext,
  GatewayAuthResult,
  GatewayCallerAuthPort,
} from "./ports/gateway-caller-auth.js";

export interface CallerAuthChainEntry {
  readonly port: GatewayCallerAuthPort;
  /** True when this adapter is the one to check a bearer token of this shape. */
  readonly handles: (token: string) => boolean;
}

const BEARER = /^Bearer\s+(\S+)\s*$/i;

/** The adapter that handles the token decides; no handler, or no bearer scheme: `invalid`. */
export const createCallerAuthChain = (
  entries: readonly CallerAuthChainEntry[],
): GatewayCallerAuthPort => ({
  kind: entries.map((e) => e.port.kind).join("+"),
  async authenticate(authorization, context?: GatewayAuthContext): Promise<GatewayAuthResult> {
    if (authorization === undefined || authorization.trim() === "") {
      return { ok: false, reason: "missing" };
    }
    const token = BEARER.exec(authorization)?.[1];
    if (!token) return { ok: false, reason: "invalid" };
    const entry = entries.find((e) => e.handles(token));
    if (!entry) return { ok: false, reason: "invalid" };
    return entry.port.authenticate(authorization, context);
  },
});

/** A compact JWT: three base64url segments. */
export const looksLikeJwt = (token: string): boolean =>
  /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*$/.test(token);
