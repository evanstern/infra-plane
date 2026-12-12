// @vitest-environment node
// Spec 033, T001: the view registry. A route describes its view in one place (`handle.view`); the
// deepest match that has one wins; otherwise the view is named after its section.
import { describe, expect, it } from "vitest";
import {
  backupSubjectView,
  backupsReportView,
  estateView,
  healthReportView,
  incidentView,
  nodeView,
  plansView,
  planView,
  serviceTabView,
  serviceView,
  stackTabView,
  stackView,
  suggestionsFor,
  timelineView,
  type ViewInfo,
  type ViewMatch,
  viewFromMatches,
  vmTabView,
  vmView,
} from "../app/lib/views";

const vmData = { vm: { vmid: 9001, name: "demo-web" }, vmid: "9001", tabs: [] };

function match(over: Partial<ViewMatch>): ViewMatch {
  return { pathname: "/", params: {}, data: undefined, handle: undefined, ...over };
}

describe("viewFromMatches", () => {
  it("reads the deepest match that has a view handle", () => {
    const matches = [
      match({ pathname: "/", data: { operator: null } }),
      match({
        pathname: "/estate/vms/9001",
        params: { vmid: "9001" },
        data: vmData,
        handle: { view: vmView },
      }),
      match({
        pathname: "/estate/vms/9001/backups",
        params: { vmid: "9001" },
        data: {},
        handle: { view: vmTabView("backups") },
      }),
    ];
    const view = viewFromMatches(matches, "/estate/vms/9001/backups");
    expect(view.name).toBe("demo-web · Backups tab");
    expect(view.key).toBe("vm:9001:backups");
    expect(view.kind).toBe("vm-tab");
  });

  it("names a VM overview after the VM, and a node after the node", () => {
    const vm = viewFromMatches(
      [
        match({
          pathname: "/estate/vms/9001",
          params: { vmid: "9001" },
          data: vmData,
          handle: { view: vmView },
        }),
      ],
      "/estate/vms/9001",
    );
    expect(vm).toMatchObject({ key: "vm:9001", name: "demo-web", kind: "vm", subject: "demo-web" });
    const node = viewFromMatches(
      [
        match({
          pathname: "/estate/nodes/node-a",
          params: { node: "node-a" },
          data: { node: { name: "node-a" }, name: "node-a" },
          handle: { view: nodeView },
        }),
      ],
      "/estate/nodes/node-a",
    );
    expect(node).toMatchObject({ key: "node:node-a", name: "node-a", kind: "node" });
  });

  it("falls back to the address when the loader had no entity or signed out", () => {
    const vm = viewFromMatches(
      [
        match({
          pathname: "/estate/vms/9001",
          params: { vmid: "9001" },
          data: { signedOut: true },
          handle: { view: vmView },
        }),
      ],
      "/estate/vms/9001",
    );
    expect(vm.name).toBe("VM 9001");
    const undef = viewFromMatches(
      [match({ params: { vmid: "7" }, data: undefined, handle: { view: vmView } })],
      "/estate/vms/7",
    );
    expect(undef.name).toBe("VM 7");
  });

  it("takes the VM name from an ancestor for a tab whose own data has none", () => {
    const view = viewFromMatches(
      [
        match({ pathname: "/estate/vms/9001", params: { vmid: "9001" }, data: vmData }),
        match({
          pathname: "/estate/vms/9001/snapshots",
          params: { vmid: "9001" },
          data: { snapshots: null },
          handle: { view: vmTabView("snapshots") },
        }),
      ],
      "/estate/vms/9001/snapshots",
    );
    expect(view.name).toBe("demo-web · Snapshots tab");
    expect(view.key).toBe("vm:9001:snapshots");
  });

  it("describes the Estate page, the backups report and a backup subject", () => {
    expect(estateView(undefined, { params: {}, ancestors: [] })).toMatchObject({
      key: "estate",
      name: "Estate",
      kind: "estate",
    });
    expect(backupsReportView(undefined, { params: {}, ancestors: [] })).toMatchObject({
      key: "estate:backups",
      name: "Backups",
      kind: "backups",
    });
    expect(healthReportView(undefined, { params: {}, ancestors: [] })).toMatchObject({
      key: "estate:health",
      name: "Health",
      kind: "health",
    });
    expect(
      vmTabView("health")(undefined, { params: { vmid: "9001" }, ancestors: [] }),
    ).toMatchObject({
      key: "vm:9001:health",
      name: "VM 9001 · Health tab",
    });
    expect(
      backupSubjectView(undefined, { params: { key: "vm:9001" }, ancestors: [] }),
    ).toMatchObject({
      key: "estate:backups:vm:9001",
      kind: "backup-subject",
    });
  });

  it("describes Plans and a plan", () => {
    expect(plansView(undefined, { params: {}, ancestors: [] })).toMatchObject({
      key: "plans",
      kind: "plans",
    });
    expect(planView(undefined, { params: { id: "p-1" }, ancestors: [] })).toMatchObject({
      key: "plan:p-1",
      kind: "plan",
    });
  });

  it("names the Timeline and a VM's Changes tab", () => {
    expect(timelineView(undefined, { params: {}, ancestors: [] })).toMatchObject({
      key: "timeline",
      name: "Timeline",
      kind: "timeline",
    });
    const changes = viewFromMatches(
      [
        match({ pathname: "/estate/vms/9001", params: { vmid: "9001" }, data: vmData }),
        match({
          pathname: "/estate/vms/9001/changes",
          params: { vmid: "9001" },
          data: {},
          handle: { view: vmTabView("changes") },
        }),
      ],
      "/estate/vms/9001/changes",
    );
    expect(changes).toMatchObject({
      key: "vm:9001:changes",
      name: "demo-web · Changes tab",
      kind: "vm-tab",
      tab: "changes",
    });
  });

  it("names an incident page after the incident, and falls back without its title", () => {
    expect(
      incidentView(
        { incident: { title: "demo-web is down" } },
        { params: { id: "i1" }, ancestors: [] },
      ),
    ).toMatchObject({ key: "incident:i1", name: "Incident · demo-web is down" });
    expect(incidentView(undefined, { params: { id: "i1" }, ancestors: [] })).toMatchObject({
      name: "Incident · Incident",
    });
  });

  it("falls back to the section name when no match has a handle", () => {
    expect(viewFromMatches([match({})], "/estate/anything")).toMatchObject({
      key: "section:estate",
      name: "Estate",
      kind: "estate",
    });
    expect(viewFromMatches([match({})], "/plans/zzz")).toMatchObject({
      key: "section:plans",
      name: "Plans",
      kind: "plans",
    });
  });

  it("uses a generic view for a page that is neither handled nor a section", () => {
    expect(viewFromMatches([match({})], "/somewhere")).toMatchObject({
      key: "page",
      kind: "other",
    });
  });

  it("ignores a handle that is not a view function or that returns null", () => {
    const view = viewFromMatches(
      [
        match({ handle: { view: () => null } }),
        match({ handle: { view: "nope" } }),
        match({ handle: undefined }),
      ],
      "/estate",
    );
    expect(view.key).toBe("section:estate");
  });
});

describe("suggestionsFor", () => {
  const base = { key: "k", icon: "view", subject: null } as const;

  it("gives two or three prompts per kind", () => {
    const kinds: ViewInfo["kind"][] = [
      "estate",
      "node",
      "vm",
      "vm-tab",
      "plans",
      "plan",
      "backups",
      "backup-subject",
      "audit",
      "settings",
      "other",
    ];
    for (const kind of kinds) {
      const n = suggestionsFor({ ...base, name: "x", kind, subject: "x", tab: "backups" }).length;
      expect(n, kind).toBeGreaterThanOrEqual(2);
      expect(n, kind).toBeLessThanOrEqual(3);
    }
  });

  it("fills in the entity's name", () => {
    const s = suggestionsFor({
      ...base,
      name: "demo-web",
      kind: "vm",
      subject: "demo-web",
    });
    expect(s).toContain("What do the docs say about demo-web?");
    expect(s).toContain("When was demo-web last backed up?");
  });

  it("differs by tab on a VM tab", () => {
    const backups = suggestionsFor({
      ...base,
      name: "demo-web · Backups tab",
      kind: "vm-tab",
      subject: "demo-web",
      tab: "backups",
    });
    const snaps = suggestionsFor({
      ...base,
      name: "demo-web · Snapshots tab",
      kind: "vm-tab",
      subject: "demo-web",
      tab: "snapshots",
    });
    expect(backups).not.toEqual(snaps);
    for (const s of [...backups, ...snaps]) expect(s).toContain("demo-web");
  });

  it("gives the Timeline and the Changes tab their own prompts", () => {
    const timeline = suggestionsFor({ ...base, name: "Timeline", kind: "timeline" });
    expect(timeline.length).toBeGreaterThanOrEqual(2);
    expect(timeline.length).toBeLessThanOrEqual(3);
    const changes = suggestionsFor({
      ...base,
      name: "demo-web · Changes tab",
      kind: "vm-tab",
      subject: "demo-web",
      tab: "changes",
    });
    const backups = suggestionsFor({
      ...base,
      name: "demo-web · Backups tab",
      kind: "vm-tab",
      subject: "demo-web",
      tab: "backups",
    });
    expect(changes).not.toEqual(backups);
    for (const s of changes) expect(s).toContain("demo-web");
  });

  it("never leaves a placeholder or an undefined in a prompt", () => {
    const s = suggestionsFor({ ...base, name: "Estate", kind: "estate" });
    for (const p of s) expect(p).not.toMatch(/undefined|null|\{|\}/);
  });
});

describe("stack views (spec 044)", () => {
  const layout = { key: "docker-example-01/demo-shop", detail: { name: "demo-shop" } };

  it("names the stack from the layout's detail and keys it by host and stack", () => {
    const view = stackView(layout, { params: { stack: layout.key }, ancestors: [] });
    expect(view).toMatchObject({
      key: "stack:docker-example-01/demo-shop",
      name: "demo-shop",
      kind: "stack",
      subject: "demo-shop",
    });
    expect(suggestionsFor(view as ViewInfo).length).toBeGreaterThanOrEqual(2);
  });

  it("names a stack tab from an ancestor's detail, with prompts for Changes and Logs", () => {
    const changes = stackTabView("changes")(undefined, {
      params: { stack: layout.key },
      ancestors: [layout],
    }) as ViewInfo;
    expect(changes).toMatchObject({
      key: "stack:docker-example-01/demo-shop:changes",
      name: "demo-shop · Changes tab",
      kind: "stack-tab",
      tab: "changes",
    });
    expect(suggestionsFor(changes)[0]).toContain("demo-shop");
    const logs = stackTabView("logs")(undefined, { params: { stack: layout.key }, ancestors: [] });
    expect(logs?.name).toBe("demo-shop · Logs tab");
    expect(suggestionsFor(logs as ViewInfo)[0]).toContain("logs");
  });
});

describe("service views (spec 046)", () => {
  it("names the service and gives it prompts", () => {
    const view = serviceView(
      { entry: { name: "shop" } },
      { params: { service: "shop" }, ancestors: [] },
    );
    expect(view).toMatchObject({ key: "service:shop", kind: "service", subject: "shop" });
    expect(suggestionsFor(view as ViewInfo).join(" ")).toContain("shop");
  });

  it("names a service tab from the layout above it", () => {
    const view = serviceTabView("docs")(undefined, {
      params: { service: "shop" },
      ancestors: [{ entry: { name: "shop" } }],
    });
    expect(view).toMatchObject({
      key: "service:shop:docs",
      name: "shop · Docs tab",
      kind: "service-tab",
      tab: "docs",
    });
    for (const tab of ["changes", "backups", "logs", "health"]) {
      const v = serviceTabView(tab)(undefined, { params: { service: "shop" }, ancestors: [] });
      expect(suggestionsFor(v as ViewInfo).length).toBeGreaterThan(0);
    }
  });
});

describe("secretsView (spec 057)", () => {
  it("names the Secrets page", async () => {
    const { secretsView } = await import("../app/lib/views");
    expect(secretsView(undefined, { params: {}, ancestors: [] })).toEqual({
      key: "secrets",
      name: "Secrets",
      icon: "view",
      kind: "secrets",
    });
  });
});

describe("driftReportView (spec 056)", () => {
  it("names the Drift report", async () => {
    const { driftReportView } = await import("../app/lib/views");
    expect(driftReportView(undefined, { params: {}, ancestors: [] })).toEqual({
      key: "estate:drift",
      name: "Drift",
      icon: "view",
      kind: "drift",
    });
  });
});
