// Fixtures for the Secrets page, the Secrets tabs and the Inbox evidence (spec 057): built to the
// contract types, placeholders only. Names, folders and ages; there is no value to put in one.
import type { SecretInventory, SecretRow, SecretSourceStatus } from "@infra-plane/contracts";

export const READ_AT = "2026-12-12T10:00:00Z";

export const SOURCE: SecretSourceStatus = {
  id: "vault",
  kind: "fake",
  reachable: true,
  readAt: READ_AT,
  error: null,
};

export const BAD_SOURCE: SecretSourceStatus = {
  id: "vault",
  kind: "vaultwarden",
  reachable: false,
  readAt: null,
  error: "The secrets manager did not answer.",
};

export const row = (over: Partial<SecretRow> = {}): SecretRow => ({
  key: "entry:shop/db-password",
  name: "db-password",
  entry: {
    sourceId: "vault",
    name: "db-password",
    folder: "shop",
    createdAt: "2026-01-01T00:00:00Z",
    revisedAt: "2026-05-26T00:00:00Z",
  },
  refs: [
    {
      sourceId: "stacks",
      host: "docker-example-01",
      stack: "demo-shop",
      unit: "db",
      name: "DB_PASSWORD",
      via: "env",
      inlineValue: false,
    },
  ],
  ageDays: 200,
  rule: {
    match: "shop/*",
    rotateEveryDays: 90,
    runbook: "https://runbooks.example.internal/rotate",
  },
  state: "overdue",
  findings: [],
  ...over,
});

export const OVERDUE = row();
export const INLINE = row({
  key: "ref:docker-example-01/demo-shop/API_KEY",
  name: "API_KEY",
  entry: null,
  ageDays: null,
  rule: null,
  state: "unmanaged",
  findings: ["inline-value"],
});
export const FRESH = row({
  key: "entry:shop/session-key",
  name: "session-key",
  ageDays: 10,
  state: "fresh",
  rule: { match: "shop/*", rotateEveryDays: 90, runbook: null },
});

export const inventory = (over: Partial<SecretInventory> = {}): SecretInventory => ({
  rows: [OVERDUE, INLINE, FRESH],
  sources: [SOURCE],
  readAt: READ_AT,
  ...over,
});

export const EMPTY_SECRETS: SecretInventory = { rows: [], sources: [], readAt: READ_AT };
