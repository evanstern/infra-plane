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
}
