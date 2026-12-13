// Spec 095 T001: the shared list of app page patterns, the matcher and the entity page paths.
import { describe, expect, it } from "vitest";
import {
  APP_PAGE_PATTERNS,
  APP_TOP_LEVEL_SECTIONS,
  entityPagePath,
  matchAppPage,
  uiIntentInputSchemas,
} from "../src/index.js";

describe("matchAppPage", () => {
  it("matches exact pages and returns the pattern", () => {
    expect(matchAppPage("/")).toBe("/");
    expect(matchAppPage("/inbox")).toBe("/inbox");
    expect(matchAppPage("/estate/reports/backups")).toBe("/estate/reports/backups");
  });

  it("matches params and tab segments", () => {
    expect(matchAppPage("/estate/vms/101")).toBe("/estate/vms/:vmid");
    expect(matchAppPage("/estate/vms/101/backups")).toBe("/estate/vms/:vmid/:tab");
    expect(matchAppPage("/estate/shares/inst/share-1")).toBe("/estate/shares/:instance/:share");
    expect(matchAppPage("/estate/shares/inst/share-1/health")).toBe(
      "/estate/shares/:instance/:share/:tab",
    );
  });

  it("prefers a static segment over a param", () => {
    expect(matchAppPage("/estate/services/new")).toBe("/estate/services/new");
    expect(matchAppPage("/estate/vms/proposals/p1")).toBe("/estate/vms/proposals/:id");
  });

  it("ignores the query string and hash and tolerates a trailing slash", () => {
    expect(matchAppPage("/estate/vms/101?run=reboot")).toBe("/estate/vms/:vmid");
    expect(matchAppPage("/estate/vms/101#top")).toBe("/estate/vms/:vmid");
    expect(matchAppPage("/inbox/")).toBe("/inbox");
  });

  it("misses addresses no page serves", () => {
    expect(matchAppPage("/estate/vm/101")).toBeNull();
    expect(matchAppPage("/estate/vms/")).toBeNull();
    expect(matchAppPage("/estate/vms/101/backups/extra")).toBeNull();
    expect(matchAppPage("/nope")).toBeNull();
    expect(matchAppPage("//estate")).toBeNull();
  });

  it("lists the top-level sections", () => {
    expect(APP_TOP_LEVEL_SECTIONS).toContain("/inbox");
    expect(APP_TOP_LEVEL_SECTIONS).toContain("/estate");
    expect(APP_TOP_LEVEL_SECTIONS.every((s) => APP_PAGE_PATTERNS.includes(s))).toBe(true);
  });
});

describe("entityPagePath", () => {
  it("maps each kind to its page", () => {
    expect(entityPagePath("vm", "101")).toBe("/estate/vms/101");
    expect(entityPagePath("vm", "101", "backups")).toBe("/estate/vms/101/backups");
    expect(entityPagePath("node", "node-a")).toBe("/estate/nodes/node-a");
    expect(entityPagePath("stack", "web")).toBe("/estate/stacks/web");
    expect(entityPagePath("service", "dns")).toBe("/estate/services/dns");
    expect(entityPagePath("share", "inst/share-1")).toBe("/estate/shares/inst/share-1");
    expect(entityPagePath("engine", "e1", "health")).toBe("/estate/engines/e1/health");
    expect(entityPagePath("plan", "p1")).toBe("/plans/p1");
    expect(entityPagePath("incident", "i1")).toBe("/incidents/i1");
  });

  it("returns only addresses a page serves, and null otherwise", () => {
    expect(entityPagePath("vm", "")).toBeNull();
    expect(entityPagePath("share", "only-one")).toBeNull();
    expect(entityPagePath("plan", "p1", "health")).toBeNull();
    expect(entityPagePath("vm", "10/1")).toBeNull();
    expect(entityPagePath("vm", "101", "a/b")).toBeNull();
  });
});

describe("navigate input", () => {
  const nav = uiIntentInputSchemas.navigate;
  it("takes exactly one of to and entity", () => {
    expect(nav.safeParse({ to: "/estate" }).success).toBe(true);
    expect(nav.safeParse({ entity: { kind: "vm", key: "101" } }).success).toBe(true);
    expect(nav.safeParse({ entity: { kind: "vm", key: "101", tab: "backups" } }).success).toBe(
      true,
    );
    expect(nav.safeParse({}).success).toBe(false);
    expect(nav.safeParse({ to: "/estate", entity: { kind: "vm", key: "101" } }).success).toBe(
      false,
    );
    expect(nav.safeParse({ entity: { kind: "banana", key: "1" } }).success).toBe(false);
  });
});
