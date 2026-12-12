// Spec 042 T002 and AC #1, #3: profiles resolve to different, capped tool sets.
import { ASSIST_PROFILE_IDS } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import {
  ASSIST_PROFILES,
  assistProfileView,
  CHAT_BASE_TOOL_SET,
  DEFAULT_AGENT_TOOL_SET,
  OPERATOR_ONLY_OPERATIONS,
  operationRegistry,
  profileOrBase,
  resolveProfileToolSet,
  toolSets,
} from "../src/index.js";

const features = { hypervisor: { taskLog: true } };
const ids = (profileId: string, f = features) =>
  resolveProfileToolSet(operationRegistry, profileOrBase(profileId as never), f).operations.map(
    (o) => o.id,
  );

describe("profiles", () => {
  it("are the seven of spec decision 4, each with a strict context schema", () => {
    expect(ASSIST_PROFILES.map((p) => p.id).sort()).toEqual([...ASSIST_PROFILE_IDS].sort());
    for (const p of ASSIST_PROFILES) {
      expect(p.context.safeParse({ unknownKey: 1 }).success, p.id).toBe(false);
      expect(p.preamble.length).toBeGreaterThan(20);
    }
  });

  it("name only operations that exist", () => {
    for (const p of ASSIST_PROFILES) {
      for (const id of [...p.tools, ...p.writes.records]) {
        expect(operationRegistry.get(id), `${p.id}: ${id}`).toBeDefined();
      }
    }
  });
});

describe("tool set per turn (AC #1)", () => {
  it("differs between the Inbox and a VM page, view tools first then base then writes", () => {
    expect(ids("inbox")).toEqual([
      "inbox_list",
      "get_plan",
      "ui.select",
      "ui.filter",
      "list_timeline",
      "get_vm",
      "show",
      "ui.navigate",
      "inbox_snooze",
      "inbox_dismiss",
      "plan_change",
    ]);
    expect(ids("estate.vm")).toEqual([
      "get_vm",
      "list_snapshots",
      "list_backups",
      "get_task_log",
      "list_timeline",
      "show",
      "ui.navigate",
      "plan_change",
    ]);
    expect(ids("inbox")).not.toEqual(ids("estate.vm"));
  });

  it("drops get_task_log when the hypervisor has no task log", () => {
    expect(ids("estate.vm", { hypervisor: { taskLog: false } })).not.toContain("get_task_log");
  });

  it("offers plan_change only where writes name plan kinds, and no record op without writes", () => {
    for (const p of ASSIST_PROFILES) {
      expect(ids(p.id).includes("plan_change"), p.id).toBe(p.writes.planKinds.length > 0);
      for (const r of ["inbox_snooze", "inbox_dismiss"]) {
        expect(ids(p.id).includes(r), `${p.id} ${r}`).toBe(p.writes.records.includes(r));
      }
    }
    expect(ids("plans.plan")).not.toContain("plan_change");
    expect(ids("timeline")).not.toContain("plan_change");
  });

  it("caps at 15 in order, and the view lists the whole profile", () => {
    const wide = {
      ...profileOrBase("inbox" as never),
      tools: operationRegistry.list.map((o) => o.id),
    };
    const r = resolveProfileToolSet(operationRegistry, wide, features);
    expect(r.operations).toHaveLength(15);
    expect(r.all.length).toBeGreaterThan(15);
    expect(r.operations.map((o) => o.id)).toEqual(r.all.slice(0, 15).map((o) => o.id));
    const view = assistProfileView(operationRegistry, wide, features);
    expect(view.count).toBe(r.all.length);
    expect(view.tools.filter((t) => t.inTurn)).toHaveLength(15);
  });

  it("a request with no profile uses base (AC #3)", () => {
    expect(profileOrBase(undefined).id).toBe("base");
    expect(ids("base")).toEqual(["list_timeline", "get_vm", "show", "ui.navigate"]);
  });

  it("never lists apply_change or any ask or audit operation", () => {
    for (const p of ASSIST_PROFILES) {
      for (const banned of ["apply_change", "ask_question", "query_audit", "whoami"]) {
        expect(ids(p.id)).not.toContain(banned);
      }
    }
  });
});

describe("record operations (sanctioned move, operator answer 2)", () => {
  it("appear only in the inbox and inbox.item profiles, never in an agent or chat.base set", () => {
    const records = operationRegistry.list.filter((o) => o.effect === "record").map((o) => o.id);
    expect(records.sort()).toEqual([
      "inbox_dismiss",
      "inbox_snooze",
      "inbox_undo",
      "update_service",
    ]);
    for (const op of records) expect(OPERATOR_ONLY_OPERATIONS).toContain(op);
    for (const p of ASSIST_PROFILES) {
      const has = ids(p.id).filter((i) => records.includes(i));
      expect(has, p.id).toEqual(
        p.id === "inbox" || p.id === "inbox.item" ? ["inbox_snooze", "inbox_dismiss"] : [],
      );
    }
    const agentOnly = [CHAT_BASE_TOOL_SET, ...toolSets.values(), DEFAULT_AGENT_TOOL_SET].flatMap(
      (s) => s.operations,
    );
    for (const op of records) expect(agentOnly).not.toContain(op);
  });
});

describe("estate.drift (spec 056)", () => {
  const withDrift = { ...features, drift: { sources: true } };

  it("reads get_drift first, then the base set", () => {
    expect(ids("estate.drift", withDrift)).toEqual([
      "get_drift",
      "list_timeline",
      "get_vm",
      "show",
      "ui.navigate",
    ]);
  });

  it("drops get_drift when no desired-state source is configured", () => {
    expect(ids("estate.drift")).not.toContain("get_drift");
  });

  it("writes nothing and takes no ids", () => {
    const p = profileOrBase("estate.drift" as never);
    expect(p.writes).toEqual({ records: [], planKinds: [] });
    expect(p.context.safeParse({}).success).toBe(true);
    expect(p.context.safeParse({ host: "x" }).success).toBe(false);
  });
});

describe("panel view", () => {
  it("carries names, titles, effects, plan kinds, count, limit, suggestions and intents", () => {
    const v = assistProfileView(operationRegistry, profileOrBase("estate.vm" as never), features);
    expect(v).toMatchObject({ id: "estate.vm", name: "VM", count: 8, limit: 15 });
    expect(v.planKinds).toContain("snapshot.rollback");
    expect(v.tools.find((t) => t.id === "plan_change")?.effect).toBe("change");
    expect(v.tools.find((t) => t.id === "ui.navigate")?.effect).toBe("ui");
    expect(v.intents).toEqual(["navigate"]);
    expect(v.suggestions.length).toBeGreaterThan(0);
  });
});
