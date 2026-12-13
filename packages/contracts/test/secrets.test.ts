import { describe, expect, it } from "vitest";
import {
  ERROR_CODES,
  SECRET_STATES,
  secretInventorySchema,
  secretMetaSchema,
  secretRefSchema,
  secretRowSchema,
  secretSourceIssueSchema,
  secretStateSchema,
} from "../src/index.js";

const meta = {
  sourceId: "vault-example",
  name: "db-password",
  folder: "shop",
  createdAt: "2026-01-01T00:00:00.000Z",
  revisedAt: "2026-06-01T00:00:00.000Z",
};
const ref = {
  sourceId: "refs-example",
  host: "docker-example-01",
  stack: "shop",
  unit: "web",
  name: "DB_PASSWORD",
  via: "env",
  inlineValue: false,
};
const row = {
  key: "shop/DB_PASSWORD",
  name: "DB_PASSWORD",
  entry: meta,
  refs: [ref],
  ageDays: 200,
  rule: { match: "shop/*", rotateEveryDays: 180, runbook: "https://docs.example.internal/rotate" },
  state: "overdue",
  findings: [],
};

describe("secret schemas", () => {
  it("know the six states, worst first", () => {
    expect(SECRET_STATES).toEqual(["overdue", "due", "unmanaged", "unknown", "no-rule", "fresh"]);
    expect(secretStateSchema.options).toEqual([...SECRET_STATES]);
  });

  it("accept a meta, a ref, a row and an inventory", () => {
    expect(secretMetaSchema.parse(meta)).toEqual(meta);
    expect(
      secretMetaSchema.parse({ ...meta, folder: null, createdAt: null, revisedAt: null }).name,
    ).toBe("db-password");
    expect(secretRefSchema.parse(ref)).toEqual(ref);
    expect(secretRowSchema.parse(row).state).toBe("overdue");
    expect(
      secretInventorySchema.parse({
        rows: [row],
        sources: [
          { id: "refs-example", kind: "stack-refs", reachable: true, readAt: null, error: null },
        ],
        readAt: "2026-12-12T00:00:00.000Z",
      }).rows,
    ).toHaveLength(1);
  });

  it("refuse any key that could carry a value, on every object", () => {
    for (const bad of ["value", "password", "notes", "totp", "fields", "secret"]) {
      expect(secretMetaSchema.safeParse({ ...meta, [bad]: "fixture-not-a-secret-1" }).success).toBe(
        false,
      );
      expect(secretRefSchema.safeParse({ ...ref, [bad]: "fixture-not-a-secret-1" }).success).toBe(
        false,
      );
      expect(secretRowSchema.safeParse({ ...row, [bad]: "fixture-not-a-secret-1" }).success).toBe(
        false,
      );
      expect(
        secretRowSchema.safeParse({ ...row, entry: { ...meta, [bad]: "fixture-not-a-secret-1" } })
          .success,
      ).toBe(false);
      expect(
        secretRowSchema.safeParse({ ...row, refs: [{ ...ref, [bad]: "fixture-not-a-secret-1" }] })
          .success,
      ).toBe(false);
      expect(
        secretInventorySchema.safeParse({ rows: [], sources: [], readAt: "x", [bad]: "y" }).success,
      ).toBe(false);
    }
  });

  it("refuse an unknown via, state or finding", () => {
    expect(secretRefSchema.safeParse({ ...ref, via: "cli" }).success).toBe(false);
    expect(secretRowSchema.safeParse({ ...row, state: "rotten" }).success).toBe(false);
    expect(secretRowSchema.safeParse({ ...row, findings: ["leaked"] }).success).toBe(false);
    expect(secretRowSchema.parse({ ...row, findings: ["inline-value"] }).findings).toEqual([
      "inline-value",
    ]);
  });

  it("have a strict source issue", () => {
    expect(
      secretSourceIssueSchema.parse({ code: "unreadable", message: "a file did not parse" }).code,
    ).toBe("unreadable");
    expect(
      secretSourceIssueSchema.safeParse({ code: "unreadable", message: "x", value: "y" }).success,
    ).toBe(false);
  });

  it("registers secrets.bad_entity as a 400, ahead of the deploy codes", () => {
    const keys = Object.keys(ERROR_CODES);
    expect(keys.indexOf("secrets.bad_entity")).toBe(keys.indexOf("deploy.no_runner") - 1);
    expect(ERROR_CODES["secrets.bad_entity"].status).toBe(400);
  });
});
