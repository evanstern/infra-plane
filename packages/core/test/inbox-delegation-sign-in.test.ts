// Spec 180 D7: the delegation.sign_in_needed Inbox kind. One item per operator with an open record,
// gone once a live session holding a refresh token exists from after the refusal.
import { describe, expect, it } from "vitest";
import {
  type DelegationSignInRecord,
  delegationSignInId,
  delegationSignInNeeded,
} from "../src/app/inbox/kinds/delegation-sign-in-needed.js";
import { ago, ctxOf, NOW } from "./support/inbox-fixtures.js";
import { createMiniStore } from "./support/mini-store.js";

const record = (subject: string, over: Partial<DelegationSignInRecord> = {}) =>
  ({
    id: delegationSignInId(subject),
    version: 1,
    createdAt: ago(3_600_000),
    subject,
    state: "open",
    at: ago(60_000).toISOString(),
    since: ago(3_600_000).toISOString(),
    count: 3,
    reason: "no-session",
    ...over,
  }) satisfies DelegationSignInRecord;

const session = (subject: string, over: Record<string, unknown> = {}) => ({
  id: `session-${subject}-${Math.random()}`,
  version: 1,
  createdAt: new Date(NOW.getTime()),
  subject,
  refreshTokenEnc: "v1.a.b.c",
  endedAt: null,
  expiresAt: new Date(NOW.getTime() + 3_600_000).toISOString(),
  ...over,
});

describe("delegation.sign_in_needed", () => {
  it("is registered under When you can and collects nothing without a store or records", async () => {
    expect(delegationSignInNeeded.group).toBe("when-you-can");
    expect(await delegationSignInNeeded.collect(ctxOf())).toEqual([]);
    expect(await delegationSignInNeeded.collect(ctxOf({ store: createMiniStore() }))).toEqual([]);
  });

  it("is one item per operator with an open record, naming no one and holding no token", async () => {
    const store = createMiniStore();
    store.seed("delegation-signin", record("op-1"));
    store.seed("delegation-signin", record("op-2", { count: 1, reason: "refresh-refused" }));
    const items = await delegationSignInNeeded.collect(ctxOf({ store }));
    expect(items).toHaveLength(2);
    const first = items[0];
    expect(first?.id).toMatch(/^delegation\.sign_in_needed:[0-9a-f]{16}$/);
    expect(first?.pill).toEqual({ family: "Run", state: "input-required" });
    expect(first?.action.href).toBe("/auth/sign-in");
    const text = JSON.stringify(items);
    expect(text).not.toContain("op-1");
    expect(text).not.toContain("op-2");
    expect(items.map((i) => i.evidence[0]?.fact)).toContain(
      "1 call refused with delegation.unavailable",
    );
  });

  it("clears once a live session with a refresh token was made after the refusal", async () => {
    const store = createMiniStore();
    store.seed("delegation-signin", record("op-1"));
    store.seed("delegation-signin", record("op-2"));
    store.seed("session", session("op-1"));
    // not enough: no refresh token, ended, expired, or made before the refusal
    store.seed("session", session("op-2", { refreshTokenEnc: undefined }));
    store.seed("session", session("op-2", { endedAt: ago(1000).toISOString() }));
    store.seed("session", session("op-2", { expiresAt: ago(1000).toISOString() }));
    store.seed("session", session("op-2", { createdAt: ago(3_600_000) }));
    const items = await delegationSignInNeeded.collect(ctxOf({ store }));
    expect(items).toHaveLength(1);
    expect(items[0]?.id).toContain(delegationSignInId("op-2").replace("delegation-signin:", ""));
  });
});
