import { describe, expect, it } from "vitest";
import {
  type Allow,
  auditEntryKey,
  filterAgentRuns,
  filterAuditEntries,
  filterInboxList,
  filterInboxListToEntity,
  filterNodes,
  filterPlans,
  filterRunbookRuns,
  filterServices,
  filterTimelineEvents,
  filterVms,
  inboxEntityKey,
} from "../src/index.js";

/** Allows what sits under vm:1 / vm:2 or is named in the list; null (no entity) only when `all`. */
const allowing =
  (keys: string[], all = false): Allow =>
  async (k) =>
    k === null ? all : keys.includes(k);

describe("list filters by scope", () => {
  it("nodes and VMs", async () => {
    const allow = allowing(["node:a", "vm:1"]);
    expect(await filterNodes([{ name: "a" }, { name: "b" }], allow)).toEqual([{ name: "a" }]);
    expect(await filterVms([{ vmid: 1 }, { vmid: 2 }], allow)).toEqual([{ vmid: 1 }]);
  });

  it("plans, by the entity each targets", async () => {
    const plans = [
      { target: { kind: "vm", vmid: 1 }, vmid: 1 },
      { target: { kind: "vm", vmid: 2 }, vmid: 2 },
      { target: { kind: "stack", host: "h", stack: "web" }, vmid: null },
      { target: { kind: "iac" }, vmid: null },
    ] as unknown as Parameters<typeof filterPlans>[0];
    expect(await filterPlans(plans, allowing(["vm:1", "stack:h/web"]))).toHaveLength(2);
    expect(await filterPlans(plans, allowing([], true))).toHaveLength(1);
  });

  it("host.command plans, by the host or VM they run on", async () => {
    const plans = [
      { target: { kind: "host-command", entity: "host:h1" }, vmid: null },
      { target: { kind: "host-command", entity: "vm:2" }, vmid: 2 },
    ] as unknown as Parameters<typeof filterPlans>[0];
    expect(await filterPlans(plans, allowing(["host:h1"]))).toHaveLength(1);
    expect(await filterPlans(plans, allowing(["vm:2"]))).toHaveLength(1);
  });

  it("timeline events, with and without an entity", async () => {
    const events = [{ entity: "vm:1" }, { entity: "vm:2" }, { entity: null }];
    expect(await filterTimelineEvents(events, allowing(["vm:1"]))).toEqual([{ entity: "vm:1" }]);
    expect(await filterTimelineEvents(events, allowing(["vm:1"], true))).toHaveLength(2);
  });

  it("audit entries, by their target or vmid; sign-in style entries only for unscoped readers", async () => {
    const entries = [
      { target: { vmid: 1 } },
      { target: { host: "h", stack: "web" } },
      { target: null, vmid: 2 },
      { target: null },
    ];
    expect(auditEntryKey(entries[1] as never)).toBe("stack:h/web");
    expect(await filterAuditEntries(entries, allowing(["vm:1", "stack:h/web"]))).toHaveLength(2);
    expect(await filterAuditEntries(entries, allowing(["vm:2"], true))).toHaveLength(2);
  });

  it("the Inbox, recomputing counts and hidden items", async () => {
    const item = (kind: string, id: string) => ({ entity: { kind, id } });
    const list = {
      groups: [
        { group: "cannot-wait", items: [item("vm", "1"), item("vm", "2")] },
        { group: "this-week", items: [item("backup", "x")] },
        { group: "when-you-can", items: [] },
      ],
      counts: { total: 3, "cannot-wait": 2, "this-week": 1, "when-you-can": 0 },
      hidden: {
        snoozed: [{ item: item("vm", "2") }, { item: item("vm", "1") }],
        dismissed: [],
        dismissedThisWeek: 0,
      },
    };
    expect(inboxEntityKey({ kind: "backup", id: "x" })).toBeNull();
    const cut = await filterInboxList(list, allowing(["vm:1"]));
    expect(cut.groups.map((g) => g.items.length)).toEqual([1, 0, 0]);
    expect(cut.counts).toMatchObject({ total: 1, "cannot-wait": 1, "this-week": 0 });
    expect(cut.hidden.snoozed).toHaveLength(1);
    const all = await filterInboxList(list, allowing(["vm:1", "vm:2"], true));
    expect(all.counts.total).toBe(3);
  });

  it("the Inbox narrowed to one entity keeps its shown items, drops hidden ones, recounts", () => {
    const item = (kind: string, id: string) => ({ entity: { kind, id } });
    const list = {
      groups: [
        { group: "cannot-wait", items: [item("vm", "1"), item("vm", "2")] },
        { group: "this-week", items: [item("vm", "1"), item("stack", "h/web")] },
        { group: "when-you-can", items: [] },
      ],
      counts: { total: 4, "cannot-wait": 2, "this-week": 2, "when-you-can": 0 },
      hidden: { snoozed: [{ item: item("vm", "1") }], dismissed: [], dismissedThisWeek: 2 },
    };
    const cut = filterInboxListToEntity(list, "vm:1");
    expect(cut.groups.map((g) => g.items.length)).toEqual([1, 1, 0]);
    expect(cut.counts).toMatchObject({ total: 2, "cannot-wait": 1, "this-week": 1 });
    expect(cut.hidden).toEqual({ snoozed: [], dismissed: [], dismissedThisWeek: 0 });
    expect(filterInboxListToEntity(list, "stack:h/web").counts.total).toBe(1);
    expect(filterInboxListToEntity(list, "vm:9").counts.total).toBe(0);
  });

  it("runbook runs by the entities their steps name, and agent runs by subject", async () => {
    const runs = [
      { steps: [{ input: { vmid: 1 } }] },
      { steps: [{ input: { vmid: 1 } }, { input: { vmid: 2 } }] },
      { steps: [{ input: null }] },
    ];
    expect(await filterRunbookRuns(runs, allowing(["vm:1"]))).toHaveLength(1);
    expect(await filterRunbookRuns(runs, allowing(["vm:1", "vm:2"], true))).toHaveLength(3);
    const agents = [
      { subject: "vm:1" },
      { subject: "vm:2" },
      { subject: "drift:abc" },
      { subject: null },
    ];
    expect(await filterAgentRuns(agents, allowing(["vm:1"]))).toEqual([{ subject: "vm:1" }]);
    expect(await filterAgentRuns(agents, allowing([], true))).toHaveLength(2);
  });

  it("catalog services", async () => {
    expect(await filterServices([{ name: "a" }, { name: "b" }], allowing(["service:b"]))).toEqual([
      { name: "b" },
    ]);
  });
});
