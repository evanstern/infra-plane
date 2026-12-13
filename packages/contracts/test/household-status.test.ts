import { describe, expect, it } from "vitest";
import {
  authzBindingInputSchema,
  authzMeSchema,
  catalogFieldsSchema,
  HOUSEHOLD_NOTE_MAX,
  HOUSEHOLD_STATE_LABELS,
  HOUSEHOLD_STATES,
  householdBlockSchema,
  householdServiceSchema,
  householdStatusSchema,
  matchAppPage,
  statusNoteInputSchema,
} from "../src/index.js";

const base = {
  displayName: null,
  purpose: "",
  placement: null,
  docs: [],
  backup: null,
  notes: "",
};

describe("household status contracts", () => {
  it("names four plain states with words", () => {
    expect(HOUSEHOLD_STATES).toEqual(["working", "slow", "not-working", "unknown"]);
    expect(HOUSEHOLD_STATE_LABELS).toEqual({
      working: "Working",
      slow: "Slow",
      "not-working": "Not working",
      unknown: "Unknown",
    });
  });

  it("accepts a role binding for household and keeps the scope open to the service to refuse", () => {
    const parsed = authzBindingInputSchema.parse({
      principal: { kind: "user", id: "someone" },
      role: "household",
      scope: "all",
    });
    expect(parsed.role).toBe("household");
  });

  it("serves /status as an app page", () => {
    expect(matchAppPage("/status")).toBe("/status");
  });

  it("reads a me answer from before the household role", () => {
    const old = authzMeSchema.parse({
      engine: "cedar",
      enforcing: true,
      settings: false,
      canChange: false,
    });
    expect(old.householdOnly).toBeUndefined();
  });

  describe("the catalog block", () => {
    it("is optional, nullable and strict", () => {
      expect(catalogFieldsSchema.parse(base).household).toBeUndefined();
      expect(catalogFieldsSchema.parse({ ...base, household: null }).household).toBeNull();
      expect(
        catalogFieldsSchema.parse({
          ...base,
          household: { show: true, name: "The shop", description: "Orders." },
        }).household,
      ).toEqual({ show: true, name: "The shop", description: "Orders." });
      expect(householdBlockSchema.safeParse({ show: true, host: "h" }).success).toBe(false);
      expect(householdBlockSchema.safeParse({ show: true, name: "" }).success).toBe(false);
    });
  });

  describe("the status note", () => {
    it("takes one line of up to 280 characters", () => {
      expect(statusNoteInputSchema.safeParse({ text: "Back at nine." }).success).toBe(true);
      expect(
        statusNoteInputSchema.safeParse({ text: "x".repeat(HOUSEHOLD_NOTE_MAX) }).success,
      ).toBe(true);
      expect(
        statusNoteInputSchema.safeParse({ text: "x".repeat(HOUSEHOLD_NOTE_MAX + 1) }).success,
      ).toBe(false);
      expect(statusNoteInputSchema.safeParse({ text: "  " }).success).toBe(false);
      expect(statusNoteInputSchema.safeParse({ text: "two\nlines" }).success).toBe(false);
    });

    it("takes an optional expiry with an offset", () => {
      expect(
        statusNoteInputSchema.safeParse({ text: "a", expiresAt: "2030-01-01T00:00:00.000Z" })
          .success,
      ).toBe(true);
      expect(statusNoteInputSchema.safeParse({ text: "a", expiresAt: null }).success).toBe(true);
      expect(statusNoteInputSchema.safeParse({ text: "a", expiresAt: "tomorrow" }).success).toBe(
        false,
      );
    });
  });

  describe("the view has no field for anything internal", () => {
    const row = {
      id: "shop",
      name: "Shop",
      description: null,
      state: "working",
      reason: null,
      since: null,
    };

    it("refuses an extra field on a service or on the view", () => {
      expect(householdServiceSchema.safeParse(row).success).toBe(true);
      expect(householdServiceSchema.safeParse({ ...row, host: "docker-01" }).success).toBe(false);
      expect(householdServiceSchema.safeParse({ ...row, checks: [] }).success).toBe(false);
      expect(
        householdServiceSchema.safeParse({ ...row, reason: { kind: "note", text: "a", by: "x" } })
          .success,
      ).toBe(false);
      expect(
        householdStatusSchema.safeParse({ services: [row], readAt: "2026-01-01T00:00:00Z" })
          .success,
      ).toBe(true);
      expect(
        householdStatusSchema.safeParse({ services: [row], readAt: "x", vms: [] }).success,
      ).toBe(false);
    });
  });
});
