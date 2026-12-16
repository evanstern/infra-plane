// Spec 032, T001: the shell's three registries. A later card turns a link or a tab on by editing
// one list, so these tests pin the order, the availability rule and the helpers around them.
import { describe, expect, it } from "vitest";
import { ENTITY_TABS, visibleTabs } from "../app/lib/entity-tabs";
import { availableSections, landingPath, SECTIONS, sectionFor } from "../app/lib/sections";
import { USER_MENU_ENTRIES, userMenuEntries } from "../app/lib/user-menu";

describe("sections", () => {
  it("lists Inbox, Estate, Plans, Timeline, Automation in that order", () => {
    expect(SECTIONS.map((s) => s.id)).toEqual(["inbox", "estate", "plans", "timeline", "agents"]);
    expect(SECTIONS.map((s) => s.label)).toEqual([
      "Inbox",
      "Estate",
      "Plans",
      "Timeline",
      "Automation",
    ]);
  });

  it("shows only the sections whose page exists, keeping the fixed order", () => {
    const ids = availableSections().map((s) => s.id);
    expect(ids).toContain("estate");
    expect(ids).toContain("plans");
    expect(ids.indexOf("estate")).toBeLessThan(ids.indexOf("plans"));
    for (const s of availableSections()) expect(s.available).toBe(true);
    // The Inbox is first (spec 034 D10); Agents turned on with spec 052.
    expect(ids[0]).toBe("inbox");
    expect(ids).toContain("timeline");
    expect(ids.indexOf("plans")).toBeLessThan(ids.indexOf("timeline"));
    expect(ids.indexOf("timeline")).toBeLessThan(ids.indexOf("agents"));
  });

  it("lands on the first available section: the Inbox", () => {
    expect(landingPath()).toBe(availableSections()[0]?.to);
    expect(landingPath()).toBe("/inbox");
  });

  it("maps a path to its section; entity pages and reports mark Estate", () => {
    expect(sectionFor("/estate")).toBe("estate");
    expect(sectionFor("/estate/vms/9001")).toBe("estate");
    expect(sectionFor("/estate/vms/9001/snapshots")).toBe("estate");
    expect(sectionFor("/estate/nodes/pve1")).toBe("estate");
    expect(sectionFor("/estate/reports/backups")).toBe("estate");
    expect(sectionFor("/plans")).toBe("plans");
    expect(sectionFor("/plans/urn%3Aip%3Aplan%3A1")).toBe("plans");
    expect(sectionFor("/inbox/abc")).toBe("inbox");
    expect(sectionFor("/timeline")).toBe("timeline");
    expect(sectionFor("/agents/runs/1")).toBe("agents");
  });

  it("marks no section for pages that are not top bar links", () => {
    for (const p of [
      "/",
      "/audit",
      "/agent-keys",
      "/settings",
      "/ask",
      "/ask/x",
      "/conversations",
    ]) {
      expect(sectionFor(p), p).toBeNull();
    }
    // A prefix is not a match: /estates is not Estate.
    expect(sectionFor("/estates")).toBeNull();
  });
});

describe("user menu", () => {
  it("holds Audit, Secrets, Agent keys, Household status and Settings, with no link to an unbuilt page", () => {
    expect(userMenuEntries().map((e) => e.label)).toEqual([
      "Audit",
      "Secrets",
      "Agent keys",
      "Household status",
      "Settings",
    ]);
    expect(userMenuEntries().map((e) => e.to)).toEqual([
      "/audit",
      "/secrets",
      "/agent-keys",
      "/status",
      "/settings",
    ]);
  });

  it("declares Policy switched off and Secrets on (spec 057), in the product order", () => {
    expect(USER_MENU_ENTRIES.map((e) => e.id)).toEqual([
      "audit",
      "policy",
      "secrets",
      "agent-keys",
      "household-status",
      "settings",
    ]);
    expect(USER_MENU_ENTRIES.find((e) => e.id === "policy")?.available).toBe(false);
    expect(USER_MENU_ENTRIES.find((e) => e.id === "secrets")?.available).toBe(true);
  });
});

describe("entity tabs", () => {
  it("orders the VM tabs as SPEC 7.2 does: Overview, Backups, Snapshots, Resources, Health, Changes, Logs, Docs", () => {
    expect(ENTITY_TABS.vm.map((t) => t.id)).toEqual([
      "overview",
      "backups",
      "snapshots",
      "resources",
      "health",
      "changes",
      "logs",
      "docs",
    ]);
    expect(ENTITY_TABS.vm.find((t) => t.id === "changes")?.path).toBe("changes");
    expect(ENTITY_TABS.vm[0]?.path).toBe("");
  });

  it("gives a node its Overview, Health, Resources (spec 106), Changes and Logs", () => {
    expect(ENTITY_TABS.node.map((t) => t.id)).toEqual([
      "overview",
      "health",
      "resources",
      "changes",
      "logs",
    ]);
  });

  it("hides a tab the entity has nothing to show on, keeping the order", () => {
    expect(visibleTabs("vm", ["overview", "snapshots"]).map((t) => t.id)).toEqual([
      "overview",
      "snapshots",
    ]);
    expect(visibleTabs("vm", ["overview", "backups", "snapshots"]).map((t) => t.id)).toEqual([
      "overview",
      "backups",
      "snapshots",
    ]);
  });
});
