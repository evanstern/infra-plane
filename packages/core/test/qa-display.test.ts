// T004 (spec 039): the `show` operation and display blocks in a turn with the tool phase.
// AC #1 a table block from list_vms + show; AC #2 the model cannot put data into a block;
// AC #3 unknown handles and bad options are refused; blocks come from stored results, also on a
// later turn; MCP gets text fallbacks only when there are displays.
import { displayPartSchema } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { invokeOperation, operationRegistry } from "../src/app/operations/index.js";
import type { QaEvent } from "../src/app/qa.js";
import { answerView } from "../src/app/qa-review.js";
import { agent, ask, readAnswer, typesOf } from "./support/qa-harness.js";
import { callsOf, setupToolTurn } from "./support/tool-turn.js";

const listVms = { name: "list_vms", arguments: {} };
const show = (args: unknown) => ({ name: "show", arguments: args });
const displaysOf = (events: readonly QaEvent[]) =>
  events.flatMap((e) => (e.type === "display" ? [e.data] : []));

describe("AC #1: list_vms then show gives a table block", () => {
  const run = async () => {
    const t = setupToolTurn({ script: [callsOf(listVms), callsOf(show({ handle: "S1" }))] });
    const vm = t.hv.vms.get(101);
    if (vm) t.hv.vms.set(101, { ...vm, uptimeSec: 987654 });
    const out = await ask(t.h, "which VMs are there?");
    await out.level3;
    return { ...t, ...out };
  };

  it("emits one display event after the sentences, and the record keeps it", async () => {
    const { h, events, claim } = await run();
    const parts = displaysOf(events);
    expect(parts).toHaveLength(1);
    const part = parts[0];
    expect(displayPartSchema.safeParse(part).success).toBe(true);
    expect(part).toMatchObject({
      kind: "table",
      handle: "S1",
      caption: "list_vms · all VMs",
      cap: null,
      openFullSize: "/",
    });
    expect(part?.fallbackText).toContain("vm-example-01");
    const order = typesOf(events);
    expect(order.indexOf("display")).toBeGreaterThan(order.lastIndexOf("sentence"));
    const rec = await readAnswer(h, claim.answer.id);
    expect(rec.displays).toEqual(parts);
    expect(answerView(rec).displays).toEqual(parts);
  });

  it("the model is told the handle to show; the show step has no handle of its own", async () => {
    const { h, claim } = await run();
    const results = h.llm.toolRequests[1]?.rounds[0]?.results ?? [];
    expect(results[0]?.content).toContain("handle S1");
    const rec = await readAnswer(h, claim.answer.id);
    expect(rec.toolCalls?.map((s) => [s.operation, s.state, s.handle])).toEqual([
      ["list_vms", "succeeded", "S1"],
      ["show", "succeeded", null],
    ]);
  });

  it("never sends the stored result: no step view, event or display carries `result`", async () => {
    const { h, events, claim } = await run();
    const rec = await readAnswer(h, claim.answer.id);
    // Uptime is in the stored result, not in the default columns.
    expect(JSON.stringify(rec.toolCalls?.[0]?.result)).toContain("987654");
    const view = answerView(rec);
    const wire = JSON.stringify([
      displaysOf(events),
      events.filter((e) => e.type === "tool"),
      view.displays,
      view.toolCalls?.map(({ rawResult: _raw, ...step }) => step),
    ]);
    expect(wire).not.toContain("987654");
    expect(wire).not.toContain('"result"');
    // The step view's own copy is the capped raw result, and nothing else.
    expect(view.toolCalls?.[0]?.rawResult).toContain("987654");
  });

  it("is audited as the asking actor, via assistant", async () => {
    const { auditEntries } = await run();
    const entries = (await auditEntries()).filter((e) => e.tool === "show");
    expect(entries.map((e) => e.outcome)).toEqual(["allowed", "succeeded"]);
    expect(entries[0]).toMatchObject({ via: "assistant", args: { handle: "S1" } });
  });
});

describe("get_vm then show gives an entity block", () => {
  it("builds name, placement, pills and facts from the result", async () => {
    const t = setupToolTurn({
      script: [callsOf({ name: "get_vm", arguments: { vmid: 101 } }, show({ handle: "S1" }))],
    });
    const { events } = await ask(t.h, "tell me about vm 101");
    const [part] = displaysOf(events);
    expect(part).toMatchObject({
      kind: "entity",
      openFullSize: "/vms/101",
      payload: { kind: "vm", name: "vm-example-01" },
    });
  });
});

describe("AC #2: the model cannot put data into a block", () => {
  it("a show call with any extra key is invalid input; no block is shown", async () => {
    const t = setupToolTurn({
      script: [
        callsOf(listVms),
        callsOf(show({ handle: "S1", rows: [{ vmid: 1 }] }), show({ handle: "S1", data: "x" })),
      ],
    });
    const { events, claim } = await ask(t.h, "which VMs are there?");
    expect(displaysOf(events)).toEqual([]);
    const rec = await readAnswer(t.h, claim.answer.id);
    const shows = rec.toolCalls?.filter((s) => s.operation === "show") ?? [];
    expect(shows.map((s) => s.state)).toEqual(["failed", "failed"]);
    expect(shows[0]?.summary).toContain("invalid arguments");
    expect("displays" in rec).toBe(false);
    // Invalid input never reaches the operation, so it is not audited.
    expect((await t.auditEntries()).filter((e) => e.tool === "show")).toEqual([]);
  });

  it("an unknown handle is refused and audited", async () => {
    const t = setupToolTurn({ script: [callsOf(listVms), callsOf(show({ handle: "S9" }))] });
    const { events, claim } = await ask(t.h, "which VMs are there?");
    expect(displaysOf(events)).toEqual([]);
    const rec = await readAnswer(t.h, claim.answer.id);
    expect(rec.toolCalls?.find((s) => s.operation === "show")?.state).toBe("refused");
    const entries = (await t.auditEntries()).filter((e) => e.tool === "show");
    expect(entries.map((e) => e.outcome)).toEqual(["allowed", "refused"]);
  });

  it("columns outside the result and filters outside its fields are refused", async () => {
    const t = setupToolTurn({
      script: [
        callsOf(listVms),
        callsOf(
          show({ handle: "S1", columns: ["name", "nope"] }),
          show({ handle: "S1", filter: { nope: 1 } }),
        ),
      ],
    });
    const { events, claim } = await ask(t.h, "which VMs are there?");
    expect(displaysOf(events)).toEqual([]);
    const rec = await readAnswer(t.h, claim.answer.id);
    expect(rec.toolCalls?.filter((s) => s.operation === "show").map((s) => s.state)).toEqual([
      "refused",
      "refused",
    ]);
  });

  it("columns and filter narrow the block using only the result's own values", async () => {
    const t = setupToolTurn({
      script: [
        callsOf(listVms),
        callsOf(
          show({
            handle: "S1",
            caption: "Running VMs",
            columns: ["vmid", "name"],
            filter: { name: "vm-example-01" },
          }),
        ),
      ],
    });
    const { events } = await ask(t.h, "which VMs are there?");
    const [part] = displaysOf(events);
    expect(part?.caption).toBe("Running VMs");
    expect(part?.payload).toMatchObject({
      columns: [{ key: "vmid" }, { key: "name" }],
      rows: [{ vmid: 101, name: "vm-example-01" }],
    });
  });

  it("a kind the tool's projector lacks falls back to its default, with a note", async () => {
    const t = setupToolTurn({
      script: [callsOf(listVms), callsOf(show({ handle: "S1", kind: "log" }))],
    });
    const { events } = await ask(t.h, "which VMs are there?");
    expect(displaysOf(events)[0]?.kind).toBe("table");
    const result = t.h.llm.toolRequests[2]?.rounds[1]?.results[0]?.content ?? "";
    expect(result).toContain("using table");
  });
});

describe("phase 2 kinds (spec 041)", () => {
  it("AC #1: list_vms + show stat gives counts by state", async () => {
    const t = setupToolTurn({
      script: [callsOf(listVms), callsOf(show({ handle: "S1", kind: "stat" }))],
    });
    const { events } = await ask(t.h, "which VMs are there?");
    const [part] = displaysOf(events);
    expect(displayPartSchema.safeParse(part).success).toBe(true);
    expect(part?.kind).toBe("stat");
    const stats =
      (part?.payload as { stats: { label: string; value: number }[] } | undefined)?.stats ?? [];
    expect(stats.length).toBeGreaterThan(0);
    expect(part?.fallbackText).toContain(`${stats[0]?.label}: ${stats[0]?.value}`);
  });

  it("AC #2: list_vms + show diagram gives a node -> VM graph with a text list", async () => {
    const t = setupToolTurn({
      script: [callsOf(listVms), callsOf(show({ handle: "S1", kind: "diagram" }))],
    });
    const { events } = await ask(t.h, "which VMs are there?");
    const [part] = displaysOf(events);
    expect(displayPartSchema.safeParse(part).success).toBe(true);
    expect(part).toMatchObject({ kind: "diagram", payload: { direction: "LR" } });
    expect(part?.fallbackText).toContain("hosts");
  });

  it("two get_vm reads + show diff gives a field diff, audited like any show", async () => {
    const t = setupToolTurn({
      script: [
        callsOf(
          { name: "get_vm", arguments: { vmid: 101 } },
          { name: "get_vm", arguments: { vmid: 102 } },
        ),
        callsOf(show({ handle: "S2", against: "S1", kind: "diff" })),
      ],
    });
    const { events } = await ask(t.h, "compare vm 101 and 102");
    const [part] = displaysOf(events);
    expect(displayPartSchema.safeParse(part).success).toBe(true);
    expect(part).toMatchObject({
      kind: "diff",
      handle: "S2",
      payload: { left: { handle: "S1" }, right: { handle: "S2" } },
    });
    expect(part?.fallbackText).toContain("- vm.vmid: 101");
    expect(part?.fallbackText).toContain("+ vm.vmid: 102");
    const entries = (await t.auditEntries()).filter((e) => e.tool === "show");
    expect(entries.map((e) => e.outcome)).toEqual(["allowed", "succeeded"]);
  });

  it("refuses a diff across operations, an unknown handle, a missing against, and a stray against", async () => {
    const t = setupToolTurn({
      script: [
        callsOf(listVms, { name: "get_vm", arguments: { vmid: 101 } }),
        callsOf(
          show({ handle: "S2", against: "S1", kind: "diff" }),
          show({ handle: "S2", against: "S9", kind: "diff" }),
          show({ handle: "S2", kind: "diff" }),
          show({ handle: "S1", against: "S2", kind: "table" }),
          show({ handle: "S2", against: "S2", kind: "diff" }),
        ),
      ],
    });
    const { events, claim } = await ask(t.h, "compare");
    expect(displaysOf(events)).toEqual([]);
    const rec = await readAnswer(t.h, claim.answer.id);
    expect(rec.toolCalls?.filter((s) => s.operation === "show").map((s) => s.state)).toEqual([
      "refused",
      "refused",
      "refused",
      "refused",
      "refused",
    ]);
    const entries = (await t.auditEntries()).filter((e) => e.tool === "show");
    expect(entries.filter((e) => e.outcome === "refused")).toHaveLength(5);
  });

  it("a show carrying nodes, edges, points, values or diagram text is invalid input", async () => {
    const t = setupToolTurn({
      script: [
        callsOf(listVms),
        callsOf(
          show({ handle: "S1", kind: "diagram", nodes: [{ id: "a" }] }),
          show({ handle: "S1", kind: "diagram", edges: [] }),
          show({ handle: "S1", kind: "chart", points: [1] }),
          show({ handle: "S1", kind: "stat", values: [1] }),
          show({ handle: "S1", kind: "diagram", mermaid: "graph LR; A-->B" }),
        ),
      ],
    });
    const { events, claim } = await ask(t.h, "which VMs are there?");
    expect(displaysOf(events)).toEqual([]);
    const rec = await readAnswer(t.h, claim.answer.id);
    const shows = rec.toolCalls?.filter((s) => s.operation === "show") ?? [];
    expect(shows.map((s) => s.state)).toEqual(Array(5).fill("failed"));
  });

  it("a kind the operation cannot feed falls back with a note", async () => {
    const t = setupToolTurn({
      script: [callsOf(listVms), callsOf(show({ handle: "S1", kind: "chart" }))],
    });
    const { events } = await ask(t.h, "which VMs are there?");
    expect(displaysOf(events)[0]?.kind).toBe("table");
    expect(t.h.llm.toolRequests[2]?.rounds[1]?.results[0]?.content ?? "").toContain("using table");
  });

  it("MCP gets the text fallback of each new kind", async () => {
    const t = setupToolTurn({
      script: [callsOf(listVms), callsOf(show({ handle: "S1", kind: "stat" }))],
    });
    const out = await invokeOperation(
      operationRegistry,
      "ask_question",
      { question: "which VMs are there?" },
      { services: t.services, actor: agent, surface: "mcp" },
    );
    if (out.kind !== "ok") throw new Error(out.kind);
    expect(out.value.displays).toEqual([
      expect.objectContaining({ kind: "stat", text: expect.stringMatching(/: \d+/) }),
    ]);
  });
});

describe("a block shown again", () => {
  it("a later turn can show a stored result of an earlier turn, with its as-of time", async () => {
    const t = setupToolTurn({
      script: [callsOf(listVms), { kind: "done" }, callsOf(show({ handle: "S1" }))],
    });
    const first = await ask(t.h, "which VMs are there?");
    await first.level3;
    const firstRec = await readAnswer(t.h, first.claim.answer.id);
    const second = await ask(t.h, "backup runbook nightly", {
      conversationId: first.claim.conversation.id,
    });
    const [part] = displaysOf(second.events);
    expect(part).toMatchObject({ kind: "table", handle: "S1" });
    expect(part?.asOf).toBe(firstRec.toolCalls?.[0]?.asOf);
  });
});

describe("turns without displays are unchanged", () => {
  it("a tool turn that never calls show has no displays key, event or view field", async () => {
    const t = setupToolTurn({ script: [callsOf(listVms)] });
    const { events, claim } = await ask(t.h, "which VMs are there?");
    expect(typesOf(events)).not.toContain("display");
    const rec = await readAnswer(t.h, claim.answer.id);
    expect("displays" in rec).toBe(false);
    expect("displays" in answerView(rec)).toBe(false);
  });
});

describe("MCP ask_question", () => {
  const askOverMcp = async (script: Parameters<typeof setupToolTurn>[0]["script"]) => {
    const t = setupToolTurn({ script });
    const out = await invokeOperation(
      operationRegistry,
      "ask_question",
      { question: "which VMs are there?" },
      { services: t.services, actor: agent, surface: "mcp" },
    );
    if (out.kind !== "ok") throw new Error(`ask_question: ${out.kind}`);
    return out.value;
  };

  it("returns each display as its text fallback", async () => {
    const value = await askOverMcp([callsOf(listVms), callsOf(show({ handle: "S1" }))]);
    expect(value.displays).toEqual([
      expect.objectContaining({
        kind: "table",
        handle: "S1",
        caption: "list_vms · all VMs",
        text: expect.stringContaining("vm-example-01"),
      }),
    ]);
  });

  it("has no displays key when the turn showed none", async () => {
    const value = await askOverMcp([callsOf(listVms)]);
    expect("displays" in value).toBe(false);
  });
});
