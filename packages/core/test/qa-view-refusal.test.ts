// Spec 092 (TASK-115): a plan the view refuses is explained to the model and stored as a refused
// step, also when the refusal comes in a later tool round and when the provider reuses call ids.
import { describe, expect, it } from "vitest";
import { profilesAllowingPlanKind } from "../src/app/assist/profiles.js";
import type { ToolCompletion } from "../src/index.js";
import { collect, operator, readAnswer } from "./support/qa-harness.js";
import { setupToolTurn } from "./support/tool-turn.js";

const getVm = { name: "get_vm", arguments: { vmid: 101 } };
const snapshot = {
  name: "plan_change",
  arguments: { action: "snapshot.create", vmid: 101, snapshotName: "before-upgrade" },
};

/** Round 1 `get_vm`, round 2 the refused `plan_change`; ids given by the caller. */
const twoRounds = (ids: [string, string]): ToolCompletion[] => [
  { kind: "calls", calls: [{ id: ids[0], ...getVm }] },
  { kind: "calls", calls: [{ id: ids[1], ...snapshot }] },
];

const turn = async (script: ToolCompletion[]) => {
  const t = setupToolTurn({ script });
  const claim = await t.h.qa.claim(operator, {
    question: "snapshot this VM",
    profileId: "inbox",
    context: {},
  });
  const sink = collect();
  await t.h.qa.run(claim, sink.emit);
  const rec = await readAnswer(t.h, claim.answer.id);
  return { t, rec, events: sink.events };
};

const answerPrompt = (t: {
  h: { llm: { calls: { messages: readonly { content: string }[] }[] } };
}) => t.h.llm.calls.flatMap((r) => r.messages.map((m) => m.content)).join("\n");

describe("a refusal in a later tool round is stored (AC 3, 4)", () => {
  it("keeps both steps, the second refused", async () => {
    const { rec } = await turn(twoRounds(["call-a", "call-b"]));
    expect(rec.toolCalls?.map((s) => [s.operation, s.state])).toEqual([
      ["get_vm", "succeeded"],
      ["plan_change", "refused"],
    ]);
    expect(rec.toolCalls?.[1]?.summary).toBe("not allowed on this view");
  });

  it("keeps both steps when the provider reuses one call id in both rounds", async () => {
    const { rec, events, t } = await turn(twoRounds(["call_0", "call_0"]));
    expect(rec.toolCalls).toHaveLength(2);
    const ids = rec.toolCalls?.map((s) => s.callId) ?? [];
    expect(new Set(ids).size).toBe(2);
    expect(ids[0]).toBe("call_0");
    expect(ids[1]).toBe("call_0~2");
    expect(rec.toolCalls?.[1]).toMatchObject({ operation: "plan_change", state: "refused" });
    // The settled step events carry the unique ids too.
    const toolIds = events.flatMap((e) => (e.type === "tool" ? [e.data.callId] : []));
    expect(new Set(toolIds)).toEqual(new Set(ids));
    // The round sent back to the model keeps the provider's id.
    const sent = t.h.llm.toolRequests.at(-1)?.rounds ?? [];
    expect(sent.map((r) => r.calls[0]?.id)).toEqual(["call_0", "call_0"]);
    expect(sent.map((r) => r.results[0]?.callId)).toEqual(["call_0", "call_0"]);
  });
});

describe("D2: the refusal names where the plan can be proposed", () => {
  it("lists the views by profile name with 'page' appended", async () => {
    const { t } = await turn(twoRounds(["call-a", "call-b"]));
    const last = t.h.llm.toolRequests.at(-1)?.rounds.at(-1)?.results[0]?.content ?? "";
    expect(last).toContain("plan_change snapshot.create is not allowed on this view");
    expect(last).toContain("the plan kinds here are vm.backup");
    expect(last).toContain("A snapshot.create plan can be proposed from: VM page.");
    expect(last).toContain("do not offer to draft it here");
  });

  it("says no page proposes a kind that no profile allows", async () => {
    const { t } = await turn([
      {
        kind: "calls",
        calls: [{ id: "c1", name: "plan_change", arguments: { action: "nope.kind" } }],
      },
    ]);
    const last = t.h.llm.toolRequests.at(-1)?.rounds.at(-1)?.results[0]?.content ?? "";
    expect(last).toContain("No page proposes a nope.kind plan in chat");
  });

  it("profilesAllowingPlanKind reads the profiles", () => {
    expect(profilesAllowingPlanKind("snapshot.create")).toEqual(["VM"]);
    expect(profilesAllowingPlanKind("vm.backup")).toContain("Inbox");
    expect(profilesAllowingPlanKind("nope.kind")).toEqual([]);
  });
});

describe("D3: the answer prompt carries the refusal and the rule", () => {
  it("lists refused steps and states the view's plan kinds", async () => {
    const { t } = await turn(twoRounds(["call-a", "call-b"]));
    const text = answerPrompt(t);
    expect(text).toContain("Refused this turn:");
    expect(text).toContain("plan_change snapshot.create: not allowed on this view");
    expect(text).toContain(
      "never offer to draft, propose or apply a plan kind this view does not allow",
    );
    expect(text).toContain("vm.backup");
  });

  it("a turn with no refusal has no refused list", async () => {
    const { t } = await turn([{ kind: "calls", calls: [{ id: "c1", ...getVm }] }]);
    const text = answerPrompt(t);
    expect(text).not.toContain("Refused this turn:");
  });
});
