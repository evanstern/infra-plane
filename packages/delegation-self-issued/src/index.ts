// The `self-issued` delegation adapter (spec 180 D5, ADR-0135): the gateway signs a short-lived ES256
// JWT for the upstream's audience with its own key. `sub` is the operator, `act.sub` the acting
// agent (the RFC 8693 actor claim), so the upstream can tell both and verify the token against the
// JWKS the gateway publishes. No identity provider is involved. The key is read from an environment
// variable by name (PEM, PKCS#8, EC P-256) or generated at start-up for a demo; its private half
// never appears in an error, a log line or the JWKS.
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  randomUUID,
} from "node:crypto";
import {
  type DelegatedToken,
  type DelegationPort,
  type DelegationRequest,
  GatewayError,
} from "@infra-plane/gateway";
import { importPKCS8, SignJWT } from "jose";

export interface SelfIssuedOptions {
  /** The gateway's public URL: the token's `iss`. */
  readonly issuer: string;
  /**
   * The signing key as PEM (PKCS#8, EC P-256). Absent: a key is generated for this process, which
   * is only for a demo: tokens do not survive a restart and replicas would not agree.
   */
  readonly privateKeyPem?: string;
  readonly clock?: () => Date;
}

/** A public key in JWKS form. */
export type PublicJwk = {
  readonly kty: "EC";
  readonly crv: "P-256";
  readonly x: string;
  readonly y: string;
  readonly kid: string;
  readonly alg: "ES256";
  readonly use: "sig";
};

export interface SelfIssuedDelegation extends DelegationPort {
  /** The key set the upstream verifies against; served at `/.well-known/jwks.json`. */
  publicKeys(): Promise<{ keys: PublicJwk[] }>;
}

/** Throws a message that names the rule, never the key. */
export const checkSigningKey = (pem: string): void => {
  let key: ReturnType<typeof createPrivateKey>;
  try {
    key = createPrivateKey(pem);
  } catch {
    throw new Error("the signing key is not a PEM private key (PKCS#8)");
  }
  if (key.asymmetricKeyType !== "ec" || key.asymmetricKeyDetails?.namedCurve !== "prime256v1") {
    throw new Error("the signing key must be an EC P-256 key (ES256)");
  }
};

const thumbprint = (jwk: { crv: string; x: string; y: string }): string =>
  createHash("sha256")
    .update(JSON.stringify({ crv: jwk.crv, kty: "EC", x: jwk.x, y: jwk.y }))
    .digest("base64url");

export const createSelfIssuedDelegation = (opts: SelfIssuedOptions): SelfIssuedDelegation => {
  const clock = opts.clock ?? (() => new Date());
  const pem =
    opts.privateKeyPem ??
    generateKeyPairSync("ec", {
      namedCurve: "P-256",
      privateKeyEncoding: { type: "pkcs8", format: "pem" },
      publicKeyEncoding: { type: "spki", format: "pem" },
    }).privateKey;
  checkSigningKey(pem);
  const exported = createPublicKey(createPrivateKey(pem)).export({ format: "jwk" });
  const kid = thumbprint(exported as { crv: string; x: string; y: string });
  const jwk: PublicJwk = {
    kty: "EC",
    crv: "P-256",
    x: String(exported.x),
    y: String(exported.y),
    kid,
    alg: "ES256",
    use: "sig",
  };
  let signing: Promise<Awaited<ReturnType<typeof importPKCS8>>> | undefined;

  return {
    adapter: "self-issued",
    async publicKeys() {
      return { keys: [jwk] };
    },
    async exchange(request: DelegationRequest): Promise<DelegatedToken> {
      const iat = Math.floor(clock().getTime() / 1000);
      const exp = iat + request.ttlSeconds;
      const jti = randomUUID();
      try {
        signing ??= importPKCS8(pem, "ES256");
        const token = await new SignJWT({
          act: { sub: request.actor.id },
          ...(request.scopes.length > 0 ? { scope: request.scopes.join(" ") } : {}),
        })
          .setProtectedHeader({ alg: "ES256", kid, typ: "JWT" })
          .setIssuer(opts.issuer)
          .setAudience(request.audience)
          .setSubject(request.subject.id)
          .setJti(jti)
          .setIssuedAt(iat)
          .setExpirationTime(exp)
          .sign(await signing);
        return { token, tokenId: jti, expiresAt: new Date(exp * 1000).toISOString() };
      } catch {
        // Never the library's message: it could carry key material from a bad import.
        throw new GatewayError(
          "delegation.unavailable",
          "The gateway could not sign a delegated token.",
        );
      }
    },
  };
};
