// Spec 076 T001: provisioning profiles, plan summaries, the iac plan request, target and
// fingerprint, the new error codes and Timeline kinds.
import { describe, expect, it } from "vitest";
import {
  describeIacCounts,
  ERROR_CODES,
  formatIacPlanTable,
  isIacPlanAction,
  outsideChanges,
  PLAN_ACTIONS,
  parseIacPlanTable,
  planChangeRequestSchema,
  planFingerprintSchema,
  planTargetSchema,
  provisioningProfileSchema,
  provisioningProfilesSchema,
  summarizeIacChanges,
  TIMELINE_KINDS,
  templatePlaceholders,
  vmProposalSchema,
} from "../src/index.js";

const profile = {
  id: "demo",
  label: "Demo",
  workspace: "main",
  repo: "example/iac",
  path: "vms/{name}.tf",
  template: "templates/vm.tf.tmpl",
  fields: [{ name: "name", type: "string" }],
};

describe("provisioning profile", () => {
  it("fills defaults", () => {
    const p = provisioningProfileSchema.parse(profile);
    expect(p).toMatchObject({ base: "main", format: "hcl", workspacePath: "" });
    expect(p.fields[0]).toMatchObject({ required: true, help: "" });
  });

  it("refuses a stray key, a missing name field, a path without {name} and a path outside the repo", () => {
    const bad = (v: unknown) => expect(provisioningProfileSchema.safeParse(v).success).toBe(false);
    bad({ ...profile, surprise: 1 });
    bad({ ...profile, fields: [{ name: "cores", type: "int" }] });
    bad({ ...profile, fields: [{ name: "name", type: "int" }] });
    bad({ ...profile, path: "vms/fixed.tf" });
    bad({ ...profile, path: "../x/{name}.tf" });
    bad({ ...profile, template: "/etc/vm.tmpl" });
    bad({ ...profile, repo: "no-slash" });
    bad({ ...profile, workspacePath: "../up" });
  });

  it("checks field rules: enum source, pattern, bounds, duplicates", () => {
    const withField = (f: unknown) => ({
      ...profile,
      fields: [{ name: "name", type: "string" }, f],
    });
    const ok = (f: unknown) => provisioningProfileSchema.safeParse(withField(f)).success;
    expect(ok({ name: "node", type: "enum", enum: { source: "hv:nodes" } })).toBe(true);
    expect(ok({ name: "size", type: "enum", enum: { source: "static", values: ["s", "m"] } })).toBe(
      true,
    );
    expect(ok({ name: "size", type: "enum", enum: { source: "static" } })).toBe(false);
    expect(ok({ name: "size", type: "enum" })).toBe(false);
    expect(ok({ name: "size", type: "string", enum: { source: "hv:nodes" } })).toBe(false);
    expect(ok({ name: "tag", type: "string", pattern: "(" })).toBe(false);
    expect(ok({ name: "tag", type: "int", pattern: "a" })).toBe(false);
    expect(ok({ name: "cores", type: "int", min: 4, max: 2 })).toBe(false);
    expect(ok({ name: "Bad-Name", type: "string" })).toBe(false);
    expect(ok({ name: "name", type: "string" })).toBe(false);
  });

  it("refuses a repeated profile id", () => {
    expect(provisioningProfilesSchema.safeParse([profile, profile]).success).toBe(false);
    expect(provisioningProfilesSchema.safeParse([profile]).success).toBe(true);
  });

  it("lists placeholders once, in order", () => {
    expect(templatePlaceholders('a "{{name}}" {{ cores }} {{name}}')).toEqual(["name", "cores"]);
  });
});

describe("plan summaries", () => {
  const changes = [
    { addr: "mod.vm.a", action: "create" },
    { addr: "mod.vm.b", action: "update" },
  ] as const;

  it("reads and writes the iac-plan table", () => {
    const text = formatIacPlanTable(changes);
    expect(parseIacPlanTable(`${text}\nnote\nfoo\tbar`)).toEqual(changes);
  });

  it("names what is outside the new file and describes counts", () => {
    expect(outsideChanges({ counts: z0(), changes: [...changes], risky: false })).toEqual([
      changes[1],
    ]);
    expect(describeIacCounts({ add: 1, change: 0, destroy: 0, replace: 0 })).toBe(
      "1 to add, 0 to change, 0 to destroy",
    );
  });
});

describe("summarizeIacChanges", () => {
  it("counts each action, drops reads and no-ops, and marks destroy or replace risky", () => {
    const s = summarizeIacChanges([
      { addr: "a", action: "create" },
      { addr: "b", action: "update" },
      { addr: "c", action: "read" },
      { addr: "d", action: "no-op" },
    ]);
    expect(s.counts).toEqual({ add: 1, change: 1, destroy: 0, replace: 0 });
    expect(s.changes.map((c) => c.addr)).toEqual(["a", "b"]);
    expect(s.risky).toBe(false);
    expect(summarizeIacChanges([{ addr: "x", action: "replace" }]).risky).toBe(true);
    expect(summarizeIacChanges([{ addr: "x", action: "delete" }]).counts.destroy).toBe(1);
  });
});

const z0 = () => ({ add: 0, change: 0, destroy: 0, replace: 0 });

describe("iac.apply on the wire", () => {
  it("is appended before ext.call, host.command and node.updates.refresh, and takes a proposal, or a workspace and revision, in params", () => {
  it("is appended before ext.call and host.command and takes a proposal, or a workspace and revision, in params", () => {
    expect(PLAN_ACTIONS.at(-4)).toBe("iac.apply");
    expect(isIacPlanAction("iac.apply")).toBe(true);
    const ok = (v: unknown) => planChangeRequestSchema.safeParse(v).success;
    expect(ok({ action: "iac.apply", params: { proposal: "p1" } })).toBe(true);
    expect(ok({ action: "iac.apply", params: { workspace: "main", revision: "abc" } })).toBe(true);
    expect(ok({ action: "iac.apply", params: { workspace: "main" } })).toBe(false);
    expect(ok({ action: "iac.apply" })).toBe(false);
    expect(ok({ action: "iac.apply", vmid: 1, params: { proposal: "p1" } })).toBe(false);
  });

  it("parses the target and the fingerprint", () => {
    expect(
      planTargetSchema.safeParse({
        kind: "iac",
        workspace: "main",
        revision: "abc",
        proposalId: null,
        name: "main",
        vmid: null,
      }).success,
    ).toBe(true);
    expect(
      planFingerprintSchema.safeParse({
        workspace: "main",
        revision: "abc",
        planHash: "h",
        targetCounter: 0,
      }).success,
    ).toBe(true);
  });
});

describe("registries", () => {
  it("appends the error codes and the Timeline kinds", () => {
    expect(Object.keys(ERROR_CODES).slice(-7)).toEqual([
      "vm.name_taken",
      "vm.field_invalid",
      "vm.template_missing",
      "iac.behind",
      "iac.plan_stale",
      "iac.plan_failed",
      "iac.apply_unsupported",
    ]);
    expect(ERROR_CODES["iac.behind"].status).toBe(409);
    expect(TIMELINE_KINDS).toEqual(
      expect.arrayContaining(["vm.proposed", "iac.applied", "iac.apply-failed"]),
    );
  });

  it("parses a proposal record view", () => {
    expect(
      vmProposalSchema.safeParse({
        id: "vm-proposal:1",
        createdAt: "2026-12-12T00:00:00Z",
        updatedAt: "2026-12-12T00:00:00Z",
        profile: "demo",
        name: "web-a",
        values: { cores: 2, tags: ["a"] },
        file: { path: "vms/web-a.tf", sha256: "x" },
        pr: { repo: "example/iac", number: 1, url: "u", state: "open", mergeCommit: null },
        speculative: { counts: z0(), changes: [], risky: false },
        state: "open",
        applyPlanId: null,
        createdBy: "operator",
      }).success,
    ).toBe(true);
  });
});
