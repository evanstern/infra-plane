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
  it("are the eight (spec 042 decision 4, and estate.map of spec 055), each with a strict context schema", () => {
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

describe("estate.map profile (spec 055)", () => {
  const graph = { hypervisor: { taskLog: true }, dependencies: { graph: true } };
  it("reads dependencies and blast radius first, and writes nothing", () => {
    expect(ids("estate.map", graph as never).slice(0, 2)).toEqual([
      "get_dependencies",
      "get_blast_radius",
    ]);
    const p = profileOrBase("estate.map" as never);
    expect(p.writes).toEqual({ records: [], planKinds: [] });
    expect(p.suggestions.map((s) => s.prompt)).toEqual([
      "What breaks if this goes away?",
      "What does this need?",
    ]);
  });

  it("takes an optional entity key and nothing else", () => {
    const p = profileOrBase("estate.map" as never);
    expect(p.context.safeParse({}).success).toBe(true);
    expect(p.context.safeParse({ entity: "vm:9001" }).success).toBe(true);
    expect(p.context.safeParse({ entity: "not a key" }).success).toBe(false);
  });
});

describe("estate.changes profile (spec 070 D7)", () => {
  it("offers the why-question chip with the entity's name left to the panel, and only reads", () => {
    const p = profileOrBase("estate.changes" as never);
    expect(p.suggestions[0]).toEqual({
      prompt: "Why is {subject} configured like this?",
      effect: "read",
    });
    expect(p.writes).toEqual({ records: [], planKinds: [] });
    expect(p.preamble).toContain("history source");
  });

  it("takes one entity key and nothing else", () => {
    const p = profileOrBase("estate.changes" as never);
    expect(p.context.safeParse({ entity: "vm:9001" }).success).toBe(true);
    expect(p.context.safeParse({}).success).toBe(false);
    expect(p.context.safeParse({ entity: "vm:9001", extra: 1 }).success).toBe(false);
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
      "start_investigation",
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
      for (const r of ["inbox_snooze", "inbox_dismiss", "start_investigation"]) {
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
  it("appear only in the inbox and inbox.item profiles (the schedule writes in none), never in an agent or chat.base set", () => {
    const all = operationRegistry.list.filter((o) => o.effect === "record").map((o) => o.id);
    // report_hypothesis is the agent's own record write (spec 053): the investigator's key only.
    // forge_open_fix_pr (spec 117) is the other: any agent key's, in the default set only.
    expect(all.filter((id) => !OPERATOR_ONLY_OPERATIONS.includes(id))).toEqual([
      "report_hypothesis",
      "forge_open_fix_pr",
      // memory_propose (spec 179) files a pending note: the default agent set and the assistant's
      // base set offer it, and only with memory configured.
      "memory_propose",
    ]);
    const records = all.filter((id) => OPERATOR_ONLY_OPERATIONS.includes(id));
    expect(records.sort()).toEqual(
      [
        "backup_skip_remove",
        "backup_skip_set",
        "clear_status_note",
        "expiry_windows_set",
        "forge_open_runbook_change",
        "gateway_upstream_disable",
        "gateway_upstream_enable",
        "gateway_upstream_reset",
        "gateway_upstream_set",
        "host_access_disable",
        "host_access_enable",
        "host_access_reset",
        "host_access_set",
        "image_open_bump_pr",
        "inbox_dismiss",
        "inbox_open_research",
        "inbox_snooze",
        "inbox_undo",
        "incident_acknowledge",
        "incident_declare",
        "incident_delete",
        "incident_members_set",
        "incident_note_add",
        "incident_note_remove",
        "incident_plan_link",
        "incident_reopen",
        "incident_resolve",
        "knowledge_capture_decision",
        "knowledge_capture_lesson",
        "knowledge_undo_capture",
        "model_local_only_set",
        "model_provider_remove",
        "model_provider_set",
        "model_role_set",
        "postmortem_edit",
        "postmortem_file",
        "postmortem_unfile",
        "runbook_run_step",
        "runbook_skip_step",
        "runbook_start_run",
        "schedule_create",
        "schedule_delete",
        "schedule_pause",
        "schedule_resume",
        "schedule_run_now",
        "schedule_update",
        "set_status_note",
        "start_investigation",
        "update_service",
        "vm_propose",
        "wiki_remove",
        "wiki_set",
        "audit_export_reset",
        "audit_export_set",
      ].sort(),
    );
    for (const op of records) expect(OPERATOR_ONLY_OPERATIONS).toContain(op);
    for (const p of ASSIST_PROFILES) {
      const has = ids(p.id).filter((i) => records.includes(i));
      // start_investigation (spec 053 T008) is offered where the operator asks why something is
      // down: an inbox item and a VM page. The base profile and the Inbox list do not carry it.
      const expected =
        p.id === "inbox"
          ? ["inbox_snooze", "inbox_dismiss"]
          : p.id === "inbox.item"
            ? ["inbox_snooze", "inbox_dismiss", "start_investigation"]
            : p.id === "estate.vm"
              ? ["start_investigation"]
              : [];
      expect(has, p.id).toEqual(expected);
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

describe("secrets (spec 057)", () => {
  const withSecrets = { ...features, secrets: { sources: true } };

  it("reads list_secrets first, then the base set", () => {
    expect(ids("secrets", withSecrets)).toEqual([
      "list_secrets",
      "list_timeline",
      "get_vm",
      "show",
      "ui.navigate",
    ]);
  });

  it("drops list_secrets when no secret source is configured", () => {
    expect(ids("secrets")).not.toContain("list_secrets");
  });

  it("writes nothing, takes no ids and refuses a request for a value", () => {
    const p = profileOrBase("secrets" as never);
    expect(p.writes).toEqual({ records: [], planKinds: [] });
    expect(p.context.safeParse({}).success).toBe(true);
    expect(p.context.safeParse({ name: "x" }).success).toBe(false);
    expect(p.preamble).toMatch(/request for a value .* is refused/);
    expect(p.limit).toMatch(/never reads or shows a secret's value/);
  });
});

describe("panel view", () => {
  it("carries names, titles, effects, plan kinds, count, limit, suggestions and intents", () => {
    const v = assistProfileView(operationRegistry, profileOrBase("estate.vm" as never), features);
    expect(v).toMatchObject({ id: "estate.vm", name: "VM", count: 9, limit: 15 });
    expect(v.planKinds).toContain("snapshot.rollback");
    expect(v.tools.find((t) => t.id === "plan_change")?.effect).toBe("change");
    expect(v.tools.find((t) => t.id === "ui.navigate")?.effect).toBe("ui");
    expect(v.intents).toEqual(["navigate"]);
    // start_investigation is a record write marked "starts a run" (spec 053 D3).
    expect(v.tools.find((t) => t.id === "start_investigation")).toMatchObject({
      effect: "record",
      mark: "run",
    });
    expect(v.suggestions.length).toBeGreaterThan(0);
  });
});
