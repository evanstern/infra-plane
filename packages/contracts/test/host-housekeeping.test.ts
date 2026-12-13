// Spec 110: the node.updates.refresh request, target and fingerprint on the wire.
import { describe, expect, it } from "vitest";
import {
  PLAN_ACTIONS,
  planChangeRequestSchema,
  planFingerprintSchema,
  planTargetSchema,
} from "../src/index.js";

const ok = (input: unknown) => planChangeRequestSchema.safeParse(input).success;

describe("node.updates.refresh on the wire", () => {
  it("is the last plan action", () => {
    expect(PLAN_ACTIONS.at(-5)).toBe("node.updates.refresh");
  });

  it("takes params.node and nothing at the top level", () => {
    expect(ok({ action: "node.updates.refresh", params: { node: "pve-a" } })).toBe(true);
    expect(ok({ action: "node.updates.refresh" })).toBe(false);
    expect(ok({ action: "node.updates.refresh", params: { node: "../x" } })).toBe(false);
    expect(ok({ action: "node.updates.refresh", vmid: 1, params: { node: "pve-a" } })).toBe(false);
    expect(ok({ action: "node.updates.refresh", host: "node:a", params: { node: "a" } })).toBe(
      false,
    );
  });

  it("parses the node target and its fingerprint", () => {
    expect(
      planTargetSchema.safeParse({
        kind: "node",
        adapter: "proxmox",
        node: "pve-a",
        name: "pve-a",
        vmid: null,
      }).success,
    ).toBe(true);
    expect(
      planFingerprintSchema.safeParse({
        node: "pve-a",
        pendingHash: "abc",
        pending: 3,
        targetCounter: 0,
      }).success,
    ).toBe(true);
  });
});
