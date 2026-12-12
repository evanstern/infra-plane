// Spec 042 AC #1 to #4 at the core: a turn with a profile gets that view's tools (AC #1), reads
// its ids again through services and cites them (AC #2), a request with no profile gets base
// (AC #3), and a ui intent is recorded and emitted but writes nothing (AC #4).
import type { UiIntentPart } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { answerView, type InboxItem, type QaEvent } from "../src/index.js";
import { collect, operator, readAnswer } from "./support/qa-harness.js";
import { callsOf, setupToolTurn } from "./support/tool-turn.js";

const item = {
  id: "plan.pending:p1",
  kind: "plan.pending",
  group: "cannot-wait",
  pill: { family: "plan", state: "pending" },
  title: "vm.reboot on vm-example-01: plan waiting for approval",
  entity: { kind: "vm", id: "101", name: "vm-example-01", href: "/estate/vms/101" },
  since: new Date("2026-12-11T10:00:00.000Z"),
  sinceWord: "waiting",
  deadline: null,
  rankReason: "Cannot wait: a plan is waiting for approval.",
  fingerprint: "abc",
  action: { label: "Open the plan", href: "/plans/p1" },
  secondary: null,
  evidence: [],
  report: { label: "Report", href: "/inbox" },
  note: null,
} as unknown as InboxItem;
const inbox = {
  item: async (id: string) => {
    if (id !== item.id) throw new Error("gone");
    return { item, disposition: null };
  },
};

const turn = async (
  t: ReturnType<typeof setupToolTurn>,
  input: Parameters<typeof t.h.qa.claim>[1],
) => {
  const claim = await t.h.qa.claim(operator, input);
  const sink = collect();
  const result = await t.h.qa.run(claim, sink.emit);
  return { claim, result, events: sink.events };
};

const offered = (t: ReturnType<typeof setupToolTurn>): string[] =>
  (t.h.llm.toolRequests[0]?.tools ?? []).map((x) => x.name);

describe("AC #1: two views, two tool sets", () => {
  it("the Inbox and a VM page send different tool sets to the model", async () => {
    const a = setupToolTurn({ script: [], extraServices: { inbox } });
    await turn(a, { question: "what is waiting?", profileId: "inbox", context: {} });
    const b = setupToolTurn({ script: [] });
    await turn(b, { question: "about this vm", profileId: "estate.vm", context: { vmid: 101 } });
    expect(offered(a)).toContain("inbox_snooze");
    expect(offered(a)).toContain("inbox_list");
    expect(offered(b)).toContain("list_snapshots");
    expect(offered(b)).not.toContain("inbox_snooze");
    expect(offered(a)).not.toEqual(offered(b));
  });
});

describe("AC #2: context is ids, facts are re-read and cited", () => {
  it("reads the item through the inbox service and cites it; extra keys are rejected", async () => {
    const t = setupToolTurn({
      script: [],
      extraServices: { inbox },
      answer: (m) => {
        const h = /\[(S\d+)\] kind=live source=live:inbox_item/.exec(
          m.map((x) => x.content).join("\n"),
        )?.[1];
        return h ? [`The item waits for approval [${h}].`] : ["NO_SUPPORTED_ANSWER"];
      },
    });
    const out = await turn(t, {
      question: "why is this here?",
      profileId: "inbox.item",
      context: { itemId: item.id },
    });
    const sentence = out.events.find((e) => e.type === "sentence");
    expect(sentence?.type === "sentence" && sentence.data.citations[0]?.source).toBe(
      "live:inbox_item",
    );
    const rec = await readAnswer(t.h, out.claim.answer.id);
    expect(rec.profileId).toBe("inbox.item");
    expect(rec.context).toEqual({ itemId: item.id });
    expect(answerView(rec)).toMatchObject({
      profileId: "inbox.item",
      context: { itemId: item.id },
    });

    await expect(
      t.h.qa.claim(operator, {
        question: "q",
        profileId: "inbox.item",
        context: { itemId: item.id, title: "a fact the browser made up" },
      }),
    ).rejects.toMatchObject({ code: "bad-input" });
    await expect(
      t.h.qa.claim(operator, { question: "q", profileId: "nope" }),
    ).rejects.toMatchObject({ code: "bad-input" });
  });

  it("leftOut sends base context and keeps the view's tools", async () => {
    const t = setupToolTurn({ script: [] });
    const out = await turn(t, {
      question: "anything",
      profileId: "estate.vm",
      context: { vmid: 101 },
      leftOut: true,
    });
    const rec = await readAnswer(t.h, out.claim.answer.id);
    expect(rec.context).toEqual({});
    expect(offered(t)).toContain("list_snapshots");
    expect(t.h.llm.toolRequests[0]?.messages.map((m) => m.content).join("\n")).not.toContain(
      "vm-example-01",
    );
  });
});

describe("AC #3: no profile", () => {
  it("a request naming no profile, resolved as base, offers the base set only", async () => {
    const t = setupToolTurn({ script: [] });
    await turn(t, { question: "hello", profileId: "base", context: {} });
    expect(offered(t)).toEqual(["list_timeline", "get_vm", "show", "ui_navigate"]);
  });

  it("a claim with no profile at all keeps the legacy chat set and stores no profile", async () => {
    const t = setupToolTurn({ script: [] });
    const out = await turn(t, { question: "hello" });
    expect(offered(t)).toContain("list_vms");
    expect((await readAnswer(t.h, out.claim.answer.id)).profileId).toBeUndefined();
  });
});

describe("AC #4: a ui intent writes nothing", () => {
  it("is recorded as a step and emitted; the store and audit hold nothing but the answer", async () => {
    const t = setupToolTurn({
      script: [callsOf({ name: "ui_filter", arguments: { field: "entity", value: "vm:101" } })],
    });
    const before = async () => ({
      audit: (await t.auditEntries()).length,
      plans: (await t.h.store.query("plan", {}, { limit: 100 })).items.length,
      dispositions: (await t.h.store.query("inbox-disposition", {}, { limit: 100 })).items.length,
    });
    const was = await before();
    const out = await turn(t, {
      question: "only show vm-example-01",
      profileId: "timeline",
      context: {},
    });
    const parts = out.events.filter(
      (e): e is Extract<QaEvent, { type: "ui-intent" }> => e.type === "ui-intent",
    );
    expect(parts.map((p) => p.data)).toEqual<UiIntentPart[]>([
      {
        callId: "call-1-ui_filter",
        intent: "filter",
        input: { field: "entity", value: "vm:101" },
      },
    ]);
    expect(await before()).toEqual(was);
    const rec = await readAnswer(t.h, out.claim.answer.id);
    expect(rec.toolCalls?.map((s) => [s.operation, s.state])).toEqual([["ui.filter", "succeeded"]]);
  });

  it("an intent the view does not declare is refused and not emitted", async () => {
    const t = setupToolTurn({
      script: [callsOf({ name: "ui_filter", arguments: { field: "entity", value: "vm:101" } })],
    });
    const out = await turn(t, {
      question: "filter",
      profileId: "plans.plan",
      context: { planId: "p1" },
    });
    expect(out.events.some((e) => e.type === "ui-intent")).toBe(false);
  });
});

describe("spec 095: navigate only to pages that exist", () => {
  const navTurn = async (args: unknown) => {
    const t = setupToolTurn({ script: [callsOf({ name: "ui_navigate", arguments: args })] });
    const out = await turn(t, { question: "jump to vm 101", profileId: "timeline", context: {} });
    const intents = out.events.filter(
      (e): e is Extract<QaEvent, { type: "ui-intent" }> => e.type === "ui-intent",
    );
    const rec = await readAnswer(t.h, out.claim.answer.id);
    return { t, intents, rec };
  };

  it("refuses a misspelled entity path, sends nothing to the browser and tells the model", async () => {
    const { t, intents, rec } = await navTurn({ to: "/estate/vm/101" });
    expect(intents).toEqual([]);
    expect(rec.toolCalls?.map((s) => [s.operation, s.state, s.summary])).toEqual([
      ["ui.navigate", "refused", "page not found"],
    ]);
    const fed = t.h.llm.toolRequests[1]?.rounds[0]?.results[0]?.content ?? "";
    expect(fed).toContain("no page serves /estate/vm/101");
    expect(fed).toContain("entity");
    expect(fed).toContain("/inbox");
    expect(fed).toContain("page was not found");
  });

  it("resolves an entity key to its page path", async () => {
    const { intents } = await navTurn({ entity: { kind: "vm", key: "101" } });
    expect(intents.map((p) => p.data)).toEqual<UiIntentPart[]>([
      { callId: "call-1-ui_navigate", intent: "navigate", input: { to: "/estate/vms/101" } },
    ]);
  });

  it("refuses an entity whose tab no page serves", async () => {
    const { intents, rec } = await navTurn({ entity: { kind: "plan", key: "p1", tab: "health" } });
    expect(intents).toEqual([]);
    expect(rec.toolCalls?.[0]?.state).toBe("refused");
  });

  it("still sends a real page path", async () => {
    const { intents } = await navTurn({ to: "/estate/vms/101/backups" });
    expect(intents.map((p) => p.data.input)).toEqual([{ to: "/estate/vms/101/backups" }]);
  });
});
