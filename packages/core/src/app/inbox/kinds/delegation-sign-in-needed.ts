// delegation.sign_in_needed (spec 180 D7, ADR-0135): an agent's call needed a delegated credential
// for its owning operator and the app holds no sign-in it can use (they never signed in through the
// identity provider since the Keycloak adapter was turned on, signed out, or the provider refused
// the stored refresh token). The call was refused with `delegation.unavailable`; this item asks the
// operator to sign in again. One item per operator, built from the open `delegation-signin`
// records; it clears itself once a live session that holds a refresh token exists for that operator
// (nothing is resolved by hand). The item names no one but "an operator" and holds no token.
import { createHash } from "node:crypto";
import { DELEGATION_SIGN_IN_NEEDED_KIND } from "@infra-plane/contracts";
import { type EvidenceRow, fingerprintOf, type InboxItem } from "../../../domain/inbox.js";
import type { StoredRecord } from "../../../ports/record-store.js";
import type { CollectContext, InboxKind } from "../types.js";

/** The record the gateway's subject-token wiring writes when it cannot find a usable sign-in. */
export interface DelegationSignInRecord extends StoredRecord {
  readonly subject: string;
  readonly state: "open";
  /** ISO time of the latest refused call. */
  readonly at: string;
  /** How many calls were refused since the first. */
  readonly count: number;
  /** ISO time of the first. */
  readonly since: string;
  /** The reason word: `no-session`, `refresh-refused`, `provider-unreachable`. */
  readonly reason: string;
}

interface SessionLike extends StoredRecord {
  readonly subject: string;
  readonly refreshTokenEnc?: string;
  readonly endedAt: string | null;
  readonly expiresAt: string;
}

export const delegationSignInId = (subject: string): string =>
  `delegation-signin:${createHash("sha256").update(subject).digest("hex").slice(0, 16)}`;

const SETTINGS = { label: "Settings", href: "/settings?open=gateway" } as const;

const itemOf = (r: DelegationSignInRecord): InboxItem => {
  const key = r.id.replace(/^delegation-signin:/, "");
  const at = new Date(r.at);
  const row = (fact: string): EvidenceRow => ({
    fact,
    source: "gateway: delegation",
    at,
    stale: false,
  });
  return {
    id: `${DELEGATION_SIGN_IN_NEEDED_KIND}:${key}`,
    kind: DELEGATION_SIGN_IN_NEEDED_KIND,
    group: "when-you-can",
    pill: { family: "Run", state: "input-required" },
    title: "An operator needs to sign in again for their agents' delegated calls",
    entity: { kind: "delegation", id: key, name: "Delegated credentials", href: SETTINGS.href },
    since: new Date(r.since),
    sinceWord: "first refused",
    deadline: null,
    rankReason:
      "When you can: agent calls that act for an operator are refused until that operator signs in again.",
    fingerprint: fingerprintOf([DELEGATION_SIGN_IN_NEEDED_KIND, key, r.reason]),
    action: { label: "Sign in again", href: "/auth/sign-in" },
    secondary: null,
    evidence: [
      row(`${r.count} call${r.count === 1 ? "" : "s"} refused with delegation.unavailable`),
      row(`Why: ${r.reason}`),
    ],
    report: SETTINGS,
    note: "Signing in again stores a fresh token for the delegation adapter; the refused calls are not retried.",
  };
};

export const delegationSignInNeeded: InboxKind = {
  id: DELEGATION_SIGN_IN_NEEDED_KIND,
  group: "when-you-can",
  async collect(ctx: CollectContext): Promise<readonly InboxItem[]> {
    const store = ctx.store;
    if (!store) return [];
    const { items } = await store.query<DelegationSignInRecord>(
      "delegation-signin",
      { where: { state: "open" } },
      { limit: 200 },
    );
    const out: InboxItem[] = [];
    for (const r of items) {
      const sessions = await store.query<SessionLike>(
        "session",
        { where: { subject: r.subject } },
        { limit: 20 },
      );
      const healed = sessions.items.some(
        (s) =>
          s.refreshTokenEnc !== undefined &&
          s.endedAt === null &&
          Date.parse(s.expiresAt) > ctx.now.getTime() &&
          s.createdAt.getTime() > Date.parse(r.at),
      );
      if (!healed) out.push(itemOf(r));
    }
    return out;
  },
};
