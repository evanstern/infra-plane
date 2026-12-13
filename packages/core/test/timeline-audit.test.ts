import { describe, expect, it } from "vitest";
import { type AuditInput, createAuditService } from "../src/app/audit-service.js";
import type { SourceQuery } from "../src/app/timeline.js";
import { createAuditEventSource } from "../src/app/timeline-audit.js";
import type { Actor } from "../src/domain/audit.js";
import type { QueryFilter, RecordStorePort } from "../src/ports/record-store.js";
import { createMiniStore } from "./support/mini-store.js";

const t0 = Date.parse("2026-12-10T10:00:00.000Z");
const operator: Actor = {
  kind: "operator",
  subject: "sub-example",
  issuer: "idp.example.internal",
};
const agent: Actor = { kind: "agent", keyId: "key-example-01" };
const SCHEDULE_TOOLS = [
  "schedule.create",
  "schedule.update",
  "schedule.pause",
  "schedule.resume",
  "schedule.delete",
  "schedule_create",
  "schedule_update",
  "schedule_pause",
  "schedule_resume",
  "schedule_delete",
  "runbook.run.finished",
];
const target = { adapter: "stub", node: "node-a", vmid: 101, name: "vm-example-01" };

const setup = () => {
  const store = createMiniStore();
  const filters: QueryFilter[] = [];
  const spy: RecordStorePort = {
    ...store,
    query: (type, filter, page) => {
      filters.push(filter);
      return store.query(type, filter, page);
    },
  };
  let now = t0;
  const audit = createAuditService(store, () => new Date(now));
  const add = async (input: Partial<AuditInput> & Pick<AuditInput, "tool">, minute = 0) => {
    now = t0 + minute * 60_000;
    return audit.record({
      actor: operator,
      surface: "ui",
      kind: "change",
      outcome: "succeeded",
      ...input,
    });
  };
  const source = createAuditEventSource(spy);
  const list = async (q: Partial<SourceQuery> = {}) =>
    (await source.list({ limit: 50, ...q })).events;
  return { store, filters, add, list, source };
};

describe("audit event source", () => {
  it("words a disk grow proposal and its applied outcome (spec 062)", async () => {
    const { add, list } = setup();
    await add(
      {
        tool: "plan_change",
        target: { vmid: 101 },
        args: { action: "vm.disk.grow", vmid: 101, params: { disk: "scsi0", newSizeGiB: 60 } },
        planId: "plan-9",
      },
      1,
    );
    await add({ tool: "apply_change.outcome", target, planId: "plan-9", outcome: "succeeded" }, 2);
    const events = await list();
    expect(events.map((e) => e.kind)).toEqual(["change.applied", "plan.proposed"]);
    expect(events[1]?.summary).toBe("Proposed disk grow scsi0 to 60 GiB of vm:101");
  });

  it("maps a settled fix pull request, with its actor, link and a context entity (spec 117 D11)", async () => {
    const { add, list } = setup();
    const args = {
      title: "Pin the relay image",
      contextIds: ["opaque-ref", "vm:101"],
      files: [{ path: "a.yaml", content: "x" }],
    };
    // The intent entry has no pull request yet and maps to nothing.
    await add({ tool: "forge_open_fix_pr", actor: agent, outcome: "allowed", args }, 1);
    await add(
      {
        tool: "forge_open_fix_pr",
        actor: agent,
        args,
        target: { repo: "demo/infra", prNumber: 7, prUrl: "https://forge.example.internal/pr/7" },
      },
      2,
    );
    const events = await list({ kinds: ["fix-pr.opened"] });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      kind: "fix-pr.opened",
      actor: agent,
      entity: "vm:101",
      link: "https://forge.example.internal/pr/7",
      summary: "Pull request opened in demo/infra: Pin the relay image",
    });
    expect(await list({ actor: "agent:key-example-01" })).toHaveLength(1);
    expect(await list({ actor: "agent:someone-else" })).toHaveLength(0);
  });

  it("maps each tool to its kind, entity, link and summary", async () => {
    const { add, list } = setup();
    const plan = await add(
      {
        tool: "plan_change",
        target: { vmid: 101 },
        args: { action: "vm.reboot", vmid: 101, params: {} },
        planId: "plan-1",
      },
      1,
    );
    await add({ tool: "approve", target, planId: "plan-1", args: { planVersion: 1 } }, 2);
    await add({ tool: "reject", target, planId: "plan-2", args: { planVersion: 1 } }, 3);
    await add({ tool: "apply_change.outcome", target, planId: "plan-1", outcome: "succeeded" }, 4);
    await add(
      {
        tool: "backups.record_proof",
        target: { key: "service:db" },
        args: { key: "service:db", outcome: "passed" },
      },
      5,
    );
    await add(
      { tool: "agent_key.create", target: { agentKeyId: "k1" }, args: { name: "ci-bot" } },
      6,
    );
    await add({ tool: "agent_key.revoke", target: { agentKeyId: "k1" } }, 7);

    const events = await list();
    expect(events.map((e) => e.kind)).toEqual([
      "agent-key.revoked",
      "agent-key.created",
      "restore-proof.recorded",
      "change.applied",
      "plan.rejected",
      "plan.approved",
      "plan.proposed",
    ]);
    const by = Object.fromEntries(events.map((e) => [e.kind, e]));
    expect(by["plan.proposed"]).toMatchObject({
      id: `audit:${plan.id.split(":").at(-1)}`,
      at: "2026-12-10T10:01:00.000Z",
      actor: operator,
      via: null,
      summary: "Proposed reboot of vm:101",
      entity: "vm:101",
      outcome: null,
      link: "/plans/plan-1",
      source: "audit",
    });
    expect(by["plan.approved"]).toMatchObject({
      summary: "Approved plan for vm-example-01",
      entity: "vm:101",
      link: "/plans/plan-1",
      outcome: null,
    });
    expect(by["plan.rejected"]).toMatchObject({
      summary: "Rejected plan for vm-example-01",
      entity: "vm:101",
      link: "/plans/plan-2",
    });
    expect(by["change.applied"]).toMatchObject({
      summary: "Applied change on vm-example-01: ok",
      entity: "vm:101",
      outcome: "ok",
      link: "/plans/plan-1",
    });
    expect(by["restore-proof.recorded"]).toMatchObject({
      summary: "Recorded restore proof for service:db",
      entity: "service:db",
      link: "/backups/service%3Adb",
    });
    expect(by["agent-key.created"]).toMatchObject({
      summary: "Created agent key ci-bot",
      entity: null,
      link: "/agent-keys",
    });
    expect(by["agent-key.revoked"]).toMatchObject({
      summary: "Revoked agent key k1",
      entity: null,
      link: "/agent-keys",
    });
  });

  it("takes the plan's name from the entry or falls back to vm:<vmid>", async () => {
    const { add, list } = setup();
    await add({ tool: "plan_change", target: { vmid: 7 }, args: { action: "snapshot.create" } });
    await add({ tool: "approve", target: null, planId: "plan-9" }, 1);
    const [approved, proposed] = await list();
    expect(proposed?.summary).toBe("Proposed snapshot of vm:7");
    expect(approved).toMatchObject({
      summary: "Approved a plan",
      entity: null,
      link: "/plans/plan-9",
    });
  });

  it("maps every audit entry of a workload plan to the stack (spec 044, D39)", async () => {
    const { add, list } = setup();
    const placed = {
      kind: "workload",
      host: "docker-example-01",
      stack: "demo-shop",
      workloadId: "w1",
      workloadName: "demo-shop-web",
      vmid: 101,
    };
    await add({
      tool: "plan_change",
      target: placed,
      args: { action: "workload.restart", host: "docker-example-01", workloadId: "w1" },
      planId: "plan-w",
    });
    await add({ tool: "approve", target: placed, planId: "plan-w" }, 1);
    await add(
      {
        tool: "apply_change.outcome",
        target: placed,
        planId: "plan-w",
        outcome: "succeeded",
      },
      2,
    );
    await add(
      {
        tool: "plan_change",
        target: placed,
        args: { action: "workload.stop" },
        planId: "plan-s",
      },
      3,
    );
    const [stop, applied, approved, proposed] = await list();
    expect(proposed).toMatchObject({
      summary: "Proposed restart of demo-shop-web",
      entity: "stack:docker-example-01/demo-shop",
    });
    expect(approved).toMatchObject({
      summary: "Approved plan for demo-shop-web",
      entity: "stack:docker-example-01/demo-shop",
    });
    expect(applied).toMatchObject({
      entity: "stack:docker-example-01/demo-shop",
      outcome: "ok",
    });
    expect(stop).toMatchObject({
      summary: "Proposed stop of demo-shop-web",
      entity: "stack:docker-example-01/demo-shop",
    });
    const onStack = await list({ entity: "stack:docker-example-01/demo-shop" });
    expect(
      onStack
        .filter((e) => e.link === "/plans/plan-w")
        .map((e) => e.kind)
        .sort(),
    ).toEqual(["change.applied", "plan.approved", "plan.proposed"]);
  });

  it("maps the apply outcome from failed and unknown entries", async () => {
    const { add, list } = setup();
    await add({ tool: "apply_change.outcome", target, outcome: "failed", reason: "x" });
    await add({ tool: "apply_change.outcome", target, outcome: "unknown" }, 1);
    const [unknown, failed] = await list();
    expect(failed).toMatchObject({
      outcome: "failed",
      summary: "Applied change on vm-example-01: failed",
    });
    expect(unknown).toMatchObject({ outcome: "unknown" });
  });

  it("never maps unmapped tools, reads, refusals or failures of the call itself", async () => {
    const { add, list } = setup();
    for (const tool of [
      "inventory.read",
      "list_plans",
      "query_audit",
      "sign_in",
      "sign_out",
      "apply_change",
      "apply_change.intent",
      "gate.recover",
      "timeline.list",
      "agent_key.list",
    ]) {
      await add({ tool, target });
    }
    await add({ tool: "plan_change", target: { vmid: 1 }, outcome: "refused", reason: "no" });
    await add({ tool: "approve", target, outcome: "failed" });
    await add({ tool: "agent_key.revoke", outcome: "refused" });
    await add({ tool: "apply_change.outcome", target, outcome: "allowed" });
    expect(await list()).toEqual([]);
  });

  it("passes via through when the entry carries it", async () => {
    const { store, add, list } = setup();
    await add({ tool: "plan_change", target: { vmid: 1 }, args: { action: "vm.start" } });
    const [only] = await list();
    expect(only?.via).toBeNull();
    // An entry written with a via field (TASK-91) is read as is.
    const e = (await store.query("audit", {}, { limit: 1 })).items[0] as Record<string, unknown>;
    await store.put("audit", {
      ...e,
      id: "urn:infra-plane:audit:ffffffff-ffff-7fff-8fff-ffffffffffff",
      via: "assistant",
      actor: agent,
    } as never);
    const events = await list();
    expect(events.find((x) => x.actor.kind === "agent")?.via).toBe("assistant");
  });

  it("filters by entity, actor, window, kinds and before", async () => {
    const { add, list } = setup();
    await add({ tool: "plan_change", target: { vmid: 101 }, args: { action: "vm.start" } }, 1);
    await add(
      {
        tool: "plan_change",
        target: { vmid: 102 },
        args: { action: "vm.start" },
        actor: agent,
        surface: "mcp",
      },
      2,
    );
    await add(
      { tool: "approve", target: { ...target, vmid: 102, name: "vm-example-02" }, planId: "p" },
      3,
    );
    await add({ tool: "backups.record_proof", target: { key: "vm:101" } }, 4);
    await add({ tool: "agent_key.create", args: { name: "k" } }, 5);

    expect((await list({ entity: "vm:101" })).map((e) => e.kind)).toEqual([
      "restore-proof.recorded",
      "plan.proposed",
    ]);
    expect(await list({ entity: "node:node-a" })).toEqual([]);
    expect((await list({ actor: "agent:key-example-01" })).map((e) => e.entity)).toEqual([
      "vm:102",
    ]);
    expect(
      (
        await list({
          from: new Date(t0 + 2 * 60_000),
          to: new Date(t0 + 4 * 60_000),
        })
      ).map((e) => e.kind),
    ).toEqual(["restore-proof.recorded", "plan.approved", "plan.proposed"]);
    expect(
      (await list({ kinds: ["plan.approved", "agent-key.created"] })).map((e) => e.kind),
    ).toEqual(["agent-key.created", "plan.approved"]);
    expect(await list({ kinds: ["backup.run"] })).toEqual([]);

    const all = await list();
    const third = all[2];
    if (!third) throw new Error("fixture");
    const older = await list({ before: { at: third.at, id: third.id } });
    expect(older.map((e) => e.id)).toEqual(all.slice(3).map((e) => e.id));
  });

  it("pages newest first and respects limit, even when many entries are filtered out", async () => {
    const { add, list } = setup();
    for (let i = 0; i < 12; i++) {
      await add({ tool: "plan_change", target: { vmid: 1 }, args: { action: "vm.start" } }, i);
      await add({ tool: "plan_change", target: { vmid: 1 }, outcome: "refused" }, i);
    }
    const events = await list({ limit: 5 });
    expect(events).toHaveLength(5);
    expect(events.map((e) => e.at)).toEqual(
      [11, 10, 9, 8, 7].map((m) => new Date(t0 + m * 60_000).toISOString()),
    );
  });

  it("queries only the mapped tools, as an any-of filter", async () => {
    const { filters, list } = setup();
    await list();
    const tools = filters.at(-1)?.where?.tool;
    expect(Array.isArray(tools) ? [...tools].sort() : tools).toEqual(
      [
        "agent_key.create",
        "agent_key.revoke",
        "apply_change.outcome",
        "approve",
        "backups.record_proof",
        "forge_open_fix_pr",
        "plan_change",
        "reject",
        ...SCHEDULE_TOOLS,
      ].sort(),
    );
    await list({ kinds: ["plan.approved", "plan.rejected"] });
    expect([...((filters.at(-1)?.where?.tool as string[]) ?? [])].sort()).toEqual([
      "approve",
      "reject",
    ]);
    await list({ actor: "system" });
    expect(filters.at(-1)?.where?.actorKey).toBe("system");
  });

  it("keeps summaries to one line of at most 160 characters", async () => {
    const { add, list } = setup();
    await add({ tool: "agent_key.create", args: { name: `a\nb ${"x".repeat(300)}` } });
    const [e] = await list();
    expect(e?.summary.length).toBeLessThanOrEqual(160);
    expect(e?.summary).not.toContain("\n");
  });

  it("maps each schedule write, from the API and the operation layer, to one schedule.change event", async () => {
    const { add, list } = setup();
    const sid = { scheduleId: "schedule:abc" };
    await add({ tool: "schedule.create", target: sid, args: { title: "Check sources" } }, 1);
    await add({ tool: "schedule_update", target: sid, args: { title: "Renamed" } }, 2);
    await add({ tool: "schedule.pause", target: sid }, 3);
    await add({ tool: "schedule_resume", target: sid }, 4);
    await add({ tool: "schedule.delete", target: sid }, 5);
    // The operation layer also writes an "allowed" entry before the write: not a second event.
    await add({ tool: "schedule_pause", target: sid, outcome: "allowed" }, 6);
    // A refused write and run_now are not schedule changes.
    await add({ tool: "schedule.pause", target: sid, outcome: "refused" }, 7);
    await add({ tool: "schedule.run_now", target: sid }, 8);
    await add({ tool: "schedule_run_now", target: sid }, 9);

    const events = await list();
    expect(events.map((e) => [e.kind, e.summary, e.link])).toEqual([
      ["schedule.change", "Deleted a schedule", null],
      ["schedule.change", "Resumed a schedule", "/agents#schedule-schedule:abc"],
      ["schedule.change", "Paused a schedule", "/agents#schedule-schedule:abc"],
      ["schedule.change", "Changed schedule Renamed", "/agents#schedule-schedule:abc"],
      ["schedule.change", "Created schedule Check sources", "/agents#schedule-schedule:abc"],
    ]);
    expect(events.every((e) => e.entity === null && e.source === "audit")).toBe(true);
  });

  it("maps a remount plan to its share, and its applied outcome to storage.remount (spec 060)", async () => {
    const { add, list } = setup();
    const mount = {
      kind: "mount",
      host: "app-01.example.internal",
      mountPoint: "/mnt/media",
      share: "nas-a/media",
      name: "app-01.example.internal:/mnt/media",
      vmid: 9001,
    };
    await add({
      tool: "plan_change",
      target: mount,
      args: { action: "storage.remount" },
      planId: "plan-m",
    });
    await add({ tool: "approve", target: mount, planId: "plan-m" }, 1);
    await add({ tool: "apply_change.outcome", target: mount, planId: "plan-m" }, 2);
    await add(
      { tool: "apply_change.outcome", target: mount, planId: "plan-n", outcome: "failed" },
      3,
    );
    await add({ tool: "apply_change.outcome", target, planId: "plan-v", outcome: "succeeded" }, 4);
    const [vmApplied, failed, ok, approved, proposed] = await list();
    expect(proposed).toMatchObject({
      kind: "plan.proposed",
      summary: "Proposed remount of app-01.example.internal:/mnt/media",
      entity: "share:nas-a/media",
    });
    expect(approved).toMatchObject({ kind: "plan.approved", entity: "share:nas-a/media" });
    expect(ok).toMatchObject({
      kind: "storage.remount",
      entity: "share:nas-a/media",
      outcome: "ok",
      link: "/plans/plan-m",
      summary: "Remounted /mnt/media on app-01.example.internal: ok",
    });
    expect(failed).toMatchObject({
      kind: "storage.remount",
      outcome: "failed",
      summary: "Remounted /mnt/media on app-01.example.internal: failed",
    });
    expect(vmApplied).toMatchObject({ kind: "change.applied", entity: "vm:101" });
    const onlyRemounts = await list({ kinds: ["storage.remount"] });
    expect(onlyRemounts.map((e) => e.kind)).toEqual(["storage.remount", "storage.remount"]);
    const onlyApplied = await list({ kinds: ["change.applied"] });
    expect(onlyApplied.map((e) => e.entity)).toEqual(["vm:101"]);
    const onShare = await list({ entity: "share:nas-a/media" });
    expect(onShare).toHaveLength(4);
  });
});
