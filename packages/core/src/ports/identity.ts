// Identity port — operator sign-in (ADR-0013).
// See specs/001-vm-lifecycle/contracts/identity-port.md.

export interface SignInStart {
  readonly redirectUrl: string;
  /** Opaque state to keep in a short-lived signed cookie until the callback. */
  readonly saved: string;
}

export interface Identity {
  readonly subject: string;
  readonly issuer: string;
  readonly displayName: string;
  /** The `name` claim, else `preferred_username`; recorded on audit entries (spec 099 D5). */
  readonly name?: string;
  readonly groups: readonly string[];
  /** Raw ID token, kept only to build a sign-out URL. */
  readonly idToken: string;
  /**
   * The provider's refresh token, only when the adapter was told to keep it (spec 180 D7). It goes
   * from the adapter to the session manager, which stores it encrypted; nothing else reads it.
   */
  readonly refreshToken?: string;
}

/** What a refresh answers with (spec 180 D7). Never logged or audited. */
export interface RefreshedTokens {
  readonly accessToken: string;
  readonly idToken?: string;
  /** A new refresh token when the provider rotates them; absent: keep the old one. */
  readonly refreshToken?: string;
  readonly expiresInSeconds: number;
}

export interface IdentityCapabilities {
  readonly endSession: boolean;
  readonly groupsClaim: boolean;
}

export interface IdentityPort {
  capabilities(): IdentityCapabilities;
  beginSignIn(returnTo: string): Promise<SignInStart>;
  /** Validates state, nonce, PKCE, issuer, audience and signature. Throws PortError(Forbidden) on failure. */
  completeSignIn(callbackUrl: URL, saved: string): Promise<Identity>;
  /** True only for the configured operator group or subject allow-list. */
  isOperator(identity: Identity): boolean;
  signOutUrl(idTokenHint: string): Promise<string | null>;
  /**
   * Exchanges a stored refresh token for fresh tokens (spec 180 D7). Present only when the adapter
   * keeps refresh tokens. Throws PortError(Forbidden) when the provider refuses it (revoked, or
   * expired) and PortError(Unreachable) when it cannot be asked.
   */
  refresh?(refreshToken: string): Promise<RefreshedTokens>;
}
