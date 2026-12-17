// The operator's own token for the delegation adapters (spec 180 D7, ADR-0135): `SubjectTokenPort`
// over the stored sessions. A session made while `IP_OIDC_KEEP_REFRESH_TOKEN=on` holds the
// provider's refresh token sealed (AES-256-GCM); this refreshes it for a fresh access token (Keycloak
// standard mode) or ID token (jwt-grant mode), writes a rotated refresh token back sealed, and keeps
// the short-lived tokens in memory only. When no usable sign-in exists (never signed in, signed out,
// session over, the provider refused the token) the answer is null, the call is refused with
// `delegation.unavailable`, and an open `delegation-signin` record asks the operator, through the
// Inbox, to sign in again. A token is never logged, audited or put in a record in the clear.

import type { SessionRecord } from "@infra-plane/api";
import {
  type DelegationSignInRecord,
  delegationSignInId,
  type IdentityPort,
  isPortError,
  openToken,
  type RecordStorePort,
  sealToken,
} from "@infra-plane/core";
import type { SubjectTokenPort } from "@infra-plane/gateway";

export interface SessionSubjectTokensOptions {
  readonly store: RecordStorePort;
  /** The sign-in adapter; one that cannot refresh makes every answer null. */
  readonly identity: Pick<IdentityPort, "refresh">;
  /** The key the session's refresh token is sealed with. */
  readonly key: Buffer;
  readonly clock: () => Date;
}

interface Held {
  readonly accessToken: string;
  readonly idToken: string | null;
  /** Epoch ms after which neither is used. */
  readonly until: number;
}

/** Tokens are used until this long before they expire. */
const MARGIN_MS = 30_000;
/** A refused call updates its record at most this often. */
const NOTE_EVERY_MS = 60_000;

export const createSessionSubjectTokens = (opts: SessionSubjectTokensOptions): SubjectTokenPort => {
  const held = new Map<string, Held>();
  const inflight = new Map<string, Promise<Held | null>>();

  /** The newest live session of the operator that holds a sealed refresh token. */
  const sessionOf = async (subject: string): Promise<SessionRecord | null> => {
    const { items } = await opts.store.query<SessionRecord>(
      "session",
      { where: { subject } },
      { limit: 20 },
    );
    const now = opts.clock().getTime();
    const live = items
      .filter(
        (s) =>
          s.refreshTokenEnc !== undefined && s.endedAt === null && Date.parse(s.expiresAt) > now,
      )
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    return live[0] ?? null;
  };

  const note = async (subject: string, reason: string): Promise<void> => {
    const id = delegationSignInId(subject);
    const now = opts.clock().toISOString();
    try {
      const existing = await opts.store.get<DelegationSignInRecord>("delegation-signin", id);
      if (!existing) {
        await opts.store.put<DelegationSignInRecord>("delegation-signin", {
          id,
          version: 1,
          createdAt: opts.clock(),
          subject,
          state: "open",
          at: now,
          since: now,
          count: 1,
          reason,
        });
        return;
      }
      if (opts.clock().getTime() - Date.parse(existing.at) < NOTE_EVERY_MS) return;
      await opts.store.compareAndSet<DelegationSignInRecord>(
        "delegation-signin",
        id,
        existing.version,
        {
          ...existing,
          version: existing.version + 1,
          // an old record that is healed starts over: its first refusal is now
          since: existing.since,
          at: now,
          count: existing.count + 1,
          reason,
        },
      );
    } catch {
      // A lost write only means the Inbox item appears on the next refusal; the call is refused anyway.
    }
  };

  const refresh = async (subject: string): Promise<Held | null> => {
    const session = await sessionOf(subject);
    if (!session?.refreshTokenEnc || !opts.identity.refresh) {
      await note(subject, "no-session");
      return null;
    }
    const plain = openToken(opts.key, session.refreshTokenEnc, session.id);
    if (plain === null) {
      await note(subject, "no-session");
      return null;
    }
    try {
      const t = await opts.identity.refresh(plain);
      if (t.refreshToken && t.refreshToken !== plain) {
        // The provider rotates: the new one replaces the old, sealed, or the next refresh fails.
        const { refreshTokenEnc: _old, ...rest } = session;
        await opts.store.compareAndSet<SessionRecord>("session", session.id, session.version, {
          ...rest,
          refreshTokenEnc: sealToken(opts.key, t.refreshToken, session.id),
          version: session.version + 1,
        });
      }
      const h: Held = {
        accessToken: t.accessToken,
        idToken: t.idToken ?? null,
        until: opts.clock().getTime() + t.expiresInSeconds * 1000 - MARGIN_MS,
      };
      held.set(subject, h);
      return h;
    } catch (err) {
      held.delete(subject);
      await note(
        subject,
        isPortError(err, "Unreachable") ? "provider-unreachable" : "refresh-refused",
      );
      return null;
    }
  };

  return {
    async subjectToken(operatorId, kind) {
      let h = held.get(operatorId);
      const usable = (x: Held | undefined): x is Held =>
        x !== undefined &&
        x.until > opts.clock().getTime() &&
        (kind === "access_token" || x.idToken !== null);
      if (!usable(h)) {
        // One refresh at a time per operator: a rotating token can be used once.
        let pending = inflight.get(operatorId);
        if (!pending) {
          pending = refresh(operatorId).finally(() => inflight.delete(operatorId));
          inflight.set(operatorId, pending);
        }
        h = (await pending) ?? undefined;
      }
      if (!h) return null;
      return kind === "access_token" ? h.accessToken : h.idToken;
    },
  };
};
