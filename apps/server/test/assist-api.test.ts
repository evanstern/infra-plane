// Spec 042 over the /api surface: the profile view (AC #1), strict context and a re-read fact
// that is cited (AC #2), `base` when no profile is sent (AC #3), and a ui intent that reaches the
// stream and writes nothing (AC #4).
import { assistProfileViewSchema, qaStreamChunkSchema } from "@infra-plane/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";
import { parseChunks, parseSse, qaFixture, settledAnswer } from "./qa-support.js";

let h: Harness;
let cookie = "";
let csrf = "";
const fixture = qaFixture(
  {
    toolScript: [],
    answers: [
      { match: /source=live:get_vm/, deltas: ["demo-web is running [S1]."] },
      { match: /./, deltas: ["NO_SUPPORTED_ANSWER"] },
    ],
  },
  { maxTurns: 20 },
);

beforeAll(async () => {
  h = await startHarness({ qa: fixture.qa });
  const r = await signIn(h, "operator@example.internal");
  cookie = `ip_session=${r.cookie}`;
  const ctx = await h.app.request("/__test/web-context", { headers: { cookie } });
  csrf = ((await ctx.json()) as { csrfToken: string }).csrfToken;
});
afterAll(async () => {
  await h.close();
});

const post = (body: unknown) =>
  h.app.request("/api/qa/turns", {
    method: "POST",
    headers: { cookie, origin: ORIGIN, "x-csrf-token": csrf, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
const get = (path: string) => h.app.request(path, { headers: { cookie } });

describe("GET /api/assist/profiles/:id (AC #1)", () => {
  it("returns a panel view that differs between the Inbox and a VM page", async () => {
    const inbox = assistProfileViewSchema.parse(
      await (await get("/api/assist/profiles/inbox")).json(),
    );
    const vm = assistProfileViewSchema.parse(
      await (await get("/api/assist/profiles/estate.vm")).json(),
    );
    expect(inbox.tools.map((t) => t.id)).toContain("inbox_snooze");
    expect(inbox.tools.find((t) => t.id === "inbox_snooze")?.effect).toBe("record");
    expect(vm.tools.map((t) => t.id)).not.toContain("inbox_snooze");
    expect(vm.planKinds).toContain("vm.reboot");
    expect(inbox.planKinds).toEqual(["vm.backup", "cert.renew"]);
    expect(inbox.limit).toBe(15);
    expect(inbox.count).toBe(inbox.tools.length);
    expect(inbox.tools.map((t) => t.id)).not.toEqual(vm.tools.map((t) => t.id));
  });

  it("refuses an unknown profile with bad-input", async () => {
    expect((await get("/api/assist/profiles/nope")).status).toBe(400);
  });
});

describe("POST /api/qa/turns with a profile", () => {
  it("rejects unknown context keys and unknown profiles with 400 (AC #2)", async () => {
    const a = await post({
      question: "q",
      profileId: "inbox.item",
      context: { itemId: "plan.pending:p1", title: "made up" },
    });
    expect(a.status).toBe(400);
    expect((await post({ question: "q", profileId: "nope" })).status).toBe(400);
    expect((await post({ question: "q", profileId: "inbox.item" })).status).toBe(400);
  });

  it("re-reads the VM from its id and cites it (AC #2), and stores profile and context", async () => {
    const res = await post({
      question: "is demo-web running?",
      profileId: "estate.vm",
      context: { vmid: 9001 },
    });
    expect(res.status).toBe(200);
    const events = parseSse(await res.text());
    const sentence = events.find((e) => e.event === "sentence")?.data;
    expect(sentence.citations[0]).toMatchObject({ source: "live:get_vm" });
    const rec = await settledAnswer(h, events[0]?.data.answerId);
    expect(rec).toMatchObject({ profileId: "estate.vm", context: { vmid: 9001 } });
    const view = (await (
      await get(`/api/qa/conversations/${events[0]?.data.conversationId}`)
    ).json()) as { turns: unknown[] };
    expect(view.turns[0]).toMatchObject({ profileId: "estate.vm", context: { vmid: 9001 } });
  });

  it("a request with no profile is asked on base (AC #3)", async () => {
    const before = fixture.llm.toolRequests.length;
    const res = await post({ question: "hello there" });
    expect(res.status).toBe(200);
    const events = parseSse(await res.text());
    const rec = await settledAnswer(h, events[0]?.data.answerId);
    expect(rec).toMatchObject({ profileId: "base", context: {} });
    const req = fixture.llm.toolRequests[before];
    expect(req?.tools.map((t) => t.name)).toEqual([
      "list_timeline",
      "get_vm",
      "show",
      "ui_navigate",
      "knowledge_search",
      "knowledge_fetch",
    ]);
  });
});

describe("a ui intent (AC #4)", () => {
  const intentFixture = qaFixture(
    {
      toolScript: [[{ name: "ui_filter", arguments: { field: "entity", value: "vm:9001" } }]],
      answers: [{ match: /./, deltas: ["NO_SUPPORTED_ANSWER"] }],
    },
    { maxTurns: 20 },
  );
  let h2: Harness;
  let cookie2 = "";
  let csrf2 = "";
  beforeAll(async () => {
    h2 = await startHarness({ qa: intentFixture.qa });
    const r = await signIn(h2, "operator@example.internal");
    cookie2 = `ip_session=${r.cookie}`;
    const ctx = await h2.app.request("/__test/web-context", { headers: { cookie: cookie2 } });
    csrf2 = ((await ctx.json()) as { csrfToken: string }).csrfToken;
  });
  afterAll(async () => {
    await h2.close();
  });

  it("sends a ui intent as data-ui-intent and writes nothing but the answer (AC #4)", async () => {
    const auditBefore = (await h2.audits()).length;
    const planBefore = (await h2.store.query("plan", {}, { limit: 100 })).items.length;
    const res = await h2.app.request("/api/qa/turns", {
      method: "POST",
      headers: {
        cookie: cookie2,
        origin: ORIGIN,
        "x-csrf-token": csrf2,
        "content-type": "application/json",
      },
      body: JSON.stringify({ question: "only show demo-web", profileId: "timeline", context: {} }),
    });
    expect(res.status).toBe(200);
    const text = await res.text();
    const chunks = parseChunks(text);
    for (const c of chunks) expect(qaStreamChunkSchema.safeParse(c).success).toBe(true);
    const part = chunks.find((c) => c.type === "data-ui-intent");
    expect(part).toMatchObject({
      type: "data-ui-intent",
      data: { intent: "filter", input: { field: "entity", value: "vm:9001" } },
    });
    const events = parseSse(text);
    await settledAnswer(h2, events[0]?.data.answerId);
    const added = (await h2.audits()).slice(auditBefore);
    // Only the operator's own question entry: no ui write, no tool audit entry for the intent.
    expect(added.map((e) => e.tool)).toEqual(["qa.ask"]);
    expect((await h2.store.query("plan", {}, { limit: 100 })).items.length).toBe(planBefore);
  });
});
