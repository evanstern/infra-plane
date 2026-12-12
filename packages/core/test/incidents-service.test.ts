// Spec 066 T001: the incident record, its versions, declare from an alert group and from any
// Inbox item, membership and auto-join (D4), notes, plans, resolve and reopen, delete (D2).
import { describe, expect, it } from "vitest";
import type { IncidentRecord } from "../src/app/incidents/types.js";
import {
  agent,
  CHECK_ITEM,
  declareFromDisk,
  MIN,
  operator,
  setupIncidents,
  system,
} from "./support/incidents.js";

const code = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: { code?: string }) => e.code ?? "other",
  );

describe("declare (D1, D2)", () => {
  it("declares from an alert group: its entity and the group become the incident's", async () => {
    const s = setupIncidents();
    const { view, groupId } = await declareFromDisk(s);
    expect(view).toMatchObject({
      title: "Disk full",
      severity: "critical",
      status: "open",
      entities: ["vm:101"],
      version: 1,
      declaredBy: operator,
      hasDraft: false,
    });
    expect(view.members).toMatchObject([{ kind: "alert-group", id: groupId, auto: false }]);
    expect(view.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(view.events.map((e) => e.kind)).toContain("incident");
    const stored = await s.store.get<IncidentRecord>("incident", view.id);
    expect(stored?.events[0]).toMatchObject({ kind: "declared", text: "Disk full" });
  });

  it("accepts the bare group id and an explicit entity list", async () => {
    const s = setupIncidents();
    await s.post([s.disk]);
    const [g] = await s.groups();
    const view = await s.incidents.declare(operator, {
      title: "x",
      severity: "warning",
      from: g?.id as string,
      entities: ["node:node-a"],
    });
    expect(view.entities).toEqual(["node:node-a"]);
  });

  it("declares from any Inbox item: that item is the first member", async () => {
    const s = setupIncidents();
    const view = await s.incidents.declare(operator, {
      title: "Site down",
      severity: "critical",
      from: CHECK_ITEM,
    });
    expect(view.entities).toEqual(["vm:101"]);
    expect(view.members).toMatchObject([{ kind: "inbox-item", id: CHECK_ITEM }]);
  });

  it("names what a declaration will group before it runs", async () => {
    const s = setupIncidents();
    expect(await s.incidents.describeSource(CHECK_ITEM)).toMatchObject({
      member: { kind: "inbox-item", id: CHECK_ITEM },
      entities: ["vm:101"],
      label: "Check site is down",
    });
  });

  it("refuses an unknown source", async () => {
    const s = setupIncidents();
    expect(
      await code(s.incidents.declare(operator, { title: "x", severity: "info", from: "nope:1" })),
    ).toBe("incident.source_not_found");
    expect(
      await code(
        s.incidents.declare(operator, { title: "x", severity: "info", from: "alert.group:gone" }),
      ),
    ).toBe("incident.source_not_found");
  });

  it("is operator-only: an agent, the system and nobody can change an incident (SC-004)", async () => {
    const s = setupIncidents();
    const { view } = await declareFromDisk(s);
    for (const who of [agent, system, { kind: "anonymous" } as const]) {
      expect(
        await code(s.incidents.declare(who, { title: "x", severity: "info", from: CHECK_ITEM })),
      ).toBe("not-operator");
      expect(await code(s.incidents.acknowledge(who, view.id))).toBe("not-operator");
      expect(await code(s.incidents.addNote(who, view.id, { text: "x" }))).toBe("not-operator");
      expect(await code(s.incidents.resolve(who, view.id, { resolution: "x" }))).toBe(
        "not-operator",
      );
      expect(await code(s.incidents.reopen(who, view.id))).toBe("not-operator");
      expect(await code(s.incidents.remove(who, view.id))).toBe("not-operator");
      expect(await code(s.incidents.setMembers(who, view.id, { add: [] }))).toBe("not-operator");
      expect(await code(s.incidents.linkPlan(who, view.id, { planId: "p" }))).toBe("not-operator");
    }
    expect((await s.incidents.get(view.id)).version).toBe(1);
  });
});

describe("changes are versions (D1)", () => {
  it("acknowledges with a note; each change is a new version with an event", async () => {
    const s = setupIncidents();
    const { view } = await declareFromDisk(s);
    s.advance(2 * MIN);
    const ack = await s.incidents.acknowledge(operator, view.id, { note: "On it" });
    expect(ack).toMatchObject({ status: "acknowledged", version: 2, acknowledgedBy: operator });
    expect(ack.notes.map((n) => n.text)).toEqual(["On it"]);
    expect(ack.acknowledgedAt).toBe(new Date(s.now()).toISOString());
    const stored = await s.store.get<IncidentRecord>("incident", view.id);
    expect(stored?.events.map((e) => e.kind)).toEqual(["declared", "acknowledged", "note"]);
  });

  it("refuses a stale version and an acknowledgement of what is not open", async () => {
    const s = setupIncidents();
    const { view } = await declareFromDisk(s);
    await s.incidents.acknowledge(operator, view.id);
    expect(
      await code(s.incidents.addNote(operator, view.id, { text: "x", expectedVersion: 1 })),
    ).toBe("incident.conflict");
    expect(await code(s.incidents.acknowledge(operator, view.id))).toBe("incident.bad_state");
  });

  it("adds and removes notes", async () => {
    const s = setupIncidents();
    const { view } = await declareFromDisk(s);
    const added = await s.incidents.addNote(operator, view.id, { text: "Restarted the service" });
    expect(added.view.notes).toHaveLength(1);
    const removed = await s.incidents.removeNote(operator, view.id, { noteId: added.noteId });
    expect(removed.notes).toEqual([]);
    expect(await code(s.incidents.removeNote(operator, view.id, { noteId: "nope" }))).toBe(
      "incident.invalid",
    );
  });

  it("sets members and reports what changed; an unknown alert group is refused", async () => {
    const s = setupIncidents();
    const { view } = await declareFromDisk(s);
    const res = await s.incidents.setMembers(operator, view.id, {
      add: [
        { kind: "inbox-item", id: CHECK_ITEM },
        { kind: "timeline-event", id: "audit:abc" },
      ],
    });
    expect(res.change.added).toHaveLength(2);
    expect(res.view.members).toHaveLength(3);
    const again = await s.incidents.setMembers(operator, view.id, {
      add: [{ kind: "inbox-item", id: CHECK_ITEM }],
      remove: [{ kind: "timeline-event", id: "audit:abc" }],
    });
    expect(again.change).toEqual({
      added: [],
      removed: [{ kind: "timeline-event", id: "audit:abc" }],
    });
    expect(
      await code(
        s.incidents.setMembers(operator, view.id, { add: [{ kind: "alert-group", id: "ghost" }] }),
      ),
    ).toBe("incident.invalid");
  });

  it("links and unlinks a plan; the plan must exist", async () => {
    const s = setupIncidents();
    const { view } = await declareFromDisk(s);
    const planId = "urn:infra-plane:plan:0190c3a0-0000-7000-8000-000000000001";
    expect(await code(s.incidents.linkPlan(operator, view.id, { planId }))).toBe(
      "incident.invalid",
    );
    await s.store.put("plan", { id: planId, version: 1, createdAt: s.now() });
    const linked = await s.incidents.linkPlan(operator, view.id, { planId });
    expect(linked.plans).toMatchObject([{ planId }]);
    expect((await s.incidents.linkPlan(operator, view.id, { planId })).version).toBe(
      linked.version,
    );
    const unlinked = await s.incidents.linkPlan(operator, view.id, { planId, unlink: true });
    expect(unlinked.plans).toEqual([]);
  });

  it("resolves with a resolution, and reopens with the resolution cleared", async () => {
    const s = setupIncidents({ startDraft: () => undefined });
    const { view } = await declareFromDisk(s);
    expect(await code(s.incidents.resolve(operator, view.id, { resolution: "  " }))).toBe(
      "incident.invalid",
    );
    const done = await s.incidents.resolve(operator, view.id, { resolution: "Freed the disk" });
    expect(done).toMatchObject({ status: "resolved", resolution: { text: "Freed the disk" } });
    expect(await code(s.incidents.resolve(operator, view.id, { resolution: "again" }))).toBe(
      "incident.bad_state",
    );
    const open = await s.incidents.reopen(operator, view.id);
    expect(open).toMatchObject({ status: "open", resolution: null, acknowledgedBy: null });
    expect(await code(s.incidents.reopen(operator, view.id))).toBe("incident.bad_state");
  });

  it("deletes only an incident with no notes and no plans, and then it is gone", async () => {
    const s = setupIncidents();
    const a = await declareFromDisk(s, "One");
    await s.incidents.addNote(operator, a.view.id, { text: "keep" });
    expect(await code(s.incidents.remove(operator, a.view.id))).toBe("incident.not_deletable");
    const b = await s.incidents.declare(operator, {
      title: "Two",
      severity: "info",
      from: CHECK_ITEM,
    });
    await s.incidents.remove(operator, b.id);
    expect(await code(s.incidents.get(b.id))).toBe("incident.not_found");
    expect((await s.incidents.list()).incidents.map((i) => i.title)).toEqual(["One"]);
  });
});

describe("list", () => {
  it("filters by status, entity and window, newest first", async () => {
    const s = setupIncidents({ startDraft: () => undefined });
    const a = await declareFromDisk(s, "Old");
    await s.incidents.resolve(operator, a.view.id, { resolution: "done" });
    s.advance(3 * 24 * 60 * MIN);
    const b = await s.incidents.declare(operator, {
      title: "New",
      severity: "warning",
      from: CHECK_ITEM,
      entities: ["node:node-a"],
    });
    const titles = async (q: Parameters<typeof s.incidents.list>[0]) =>
      (await s.incidents.list(q)).incidents.map((i) => i.title);
    expect(await titles({})).toEqual(["New", "Old"]);
    expect(await titles({ status: "open" })).toEqual(["New"]);
    expect(await titles({ entity: "node:node-a" })).toEqual(["New"]);
    expect(await titles({ window: "24h" })).toEqual(["New"]);
    expect(await titles({ window: "7d" })).toEqual(["New", "Old"]);
    expect(b.link).toBe(`/incidents/${b.id}`);
  });
});

describe("auto-join (D4)", () => {
  it("a new alert group on an entity of an open incident joins it and says so in the audit log", async () => {
    const s = setupIncidents();
    const { view } = await declareFromDisk(s);
    await s.post([{ id: "cpu", name: "CPU high", severity: "warning", entity: "vm:101" }]);
    // The same group (same entity key) takes the alert: no new group, so no join.
    expect((await s.incidents.get(view.id)).members).toHaveLength(1);
    // A group on a different key for the same entity does not exist; use a second entity.
    const other = await s.incidents.declare(operator, {
      title: "Node",
      severity: "critical",
      from: CHECK_ITEM,
      entities: ["node:node-a"],
    });
    await s.post([{ id: "load", name: "Load", severity: "warning", entity: "node:node-a" }]);
    const joined = await s.incidents.get(other.id);
    expect(joined.members).toMatchObject([
      { kind: "inbox-item" },
      { kind: "alert-group", auto: true, addedBy: { kind: "system" } },
    ]);
    expect(s.audits.find((a) => a.tool === "incident.auto_join")).toMatchObject({
      actor: { kind: "system" },
      target: { id: other.id },
    });
  });

  it("joins the most recently declared open incident; a resolved one takes nothing", async () => {
    const s = setupIncidents({ startDraft: () => undefined });
    const mk = (title: string) =>
      s.incidents.declare(operator, {
        title,
        severity: "critical",
        from: CHECK_ITEM,
        entities: ["node:node-a"],
      });
    const older = await mk("older");
    s.advance(MIN);
    const newer = await mk("newer");
    await s.post([{ id: "a", name: "A", severity: "warning", entity: "node:node-a" }]);
    expect((await s.incidents.get(newer.id)).members).toHaveLength(2);
    expect((await s.incidents.get(older.id)).members).toHaveLength(1);
    await s.incidents.resolve(operator, newer.id, { resolution: "ok" });
    await s.incidents.resolve(operator, older.id, { resolution: "ok" });
    await s.post([
      { id: "b", name: "B", severity: "warning", entity: "node:node-a", status: "resolved" },
    ]);
    await s.post([{ id: "c", name: "C", severity: "warning", entity: "node:node-b" }]);
    expect((await s.incidents.get(newer.id)).members).toHaveLength(2);
  });

  it("an alert on the entity after resolve is a new group, not a member", async () => {
    const s = setupIncidents({ startDraft: () => undefined });
    const a = await s.incidents.declare(operator, {
      title: "x",
      severity: "critical",
      from: CHECK_ITEM,
      entities: ["node:node-a"],
    });
    await s.incidents.resolve(operator, a.id, { resolution: "ok" });
    await s.post([{ id: "z", name: "Z", severity: "warning", entity: "node:node-a" }]);
    expect((await s.incidents.get(a.id)).members).toHaveLength(1);
    expect(await s.groups()).toHaveLength(1);
  });
});
