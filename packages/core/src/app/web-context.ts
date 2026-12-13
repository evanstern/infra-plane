// The contract between the server (Hono) and the web UI (React Router loaders).
// The server builds one WebLoadContext per request; loaders call it instead of HTTP.
// Plain types only: the web package and the server share them without a runtime import cycle.

export interface OperatorView {
  readonly subject: string;
  readonly issuer: string;
  readonly displayName: string;
}

export interface WebLoadContext {
  /** The signed-in operator, or null. Resolved server-side once per request. */
  identity(): Promise<OperatorView | null>;
  /**
   * True when the signed-in person holds only the household role (ADR-0126). Optional: a host
   * without authorization answers false, and the root loader then sends no one to /status.
   */
  householdOnly?(): Promise<boolean>;
  /** CSRF token for this session, sent back by the UI on state-changing /api calls. */
  csrfToken(): Promise<string | null>;
  /** The deployment time zone (IP_TIMEZONE), an IANA name; absent when the host does not say. */
  readonly timeZone?: string;
}

export type WebRequestHandler = (request: Request, context: WebLoadContext) => Promise<Response>;
