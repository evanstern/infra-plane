// Spec 038 over the /api surface: a tool-capable model runs the tool phase, the answer cites the
// live chunk, and the audit trail records the tool call as made via the assistant.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";
import { parseSse, qaFixture, settledAnswer } from "./qa-support.js";

let h: Harness;
const fixture = qaFixture(
  {
    toolScript: [[{ name: "get_vm", arguments: { vmid: 9001 } }]],
    answers: [{ match: /source=live:get_vm/, deltas: ["demo-web is running [S1]."] }],
  },
  { maxTurns: 3 },
);

beforeAll(async () => {
  h = await startHarness({ qa: fixture.qa });
});
afterAll(async () => {
  await h.close();
});

describe("POST /api/qa/turns with a tool-calling model", () => {
  it("cites the live get_vm chunk and audits get_vm via the assistant", async () => {
    const r = await signIn(h, "operator@example.internal");
    if (!r.cookie) throw new Error("no session cookie");
    const ctx = await h.app.request("/__test/web-context", {
      headers: { cookie: `ip_session=${r.cookie}` },
    });
    const csrf = ((await ctx.json()) as { csrfToken: string }).csrfToken;
    const res = await h.app.request("/api/qa/turns", {
      method: "POST",
      headers: {
        cookie: `ip_session=${r.cookie}`,
        origin: ORIGIN,
        "x-csrf-token": csrf,
        "content-type": "application/json",
      },
      body: JSON.stringify({ question: "is demo-web running?" }),
    });
    expect(res.status).toBe(200);
    const events = parseSse(await res.text());
    expect(events.at(-1)?.event).toBe("done");
    const sentence = events.find((e) => e.event === "sentence")?.data;
    expect(sentence.text).toBe("demo-web is running [S1].");
    expect(sentence.citations[0]).toMatchObject({ handle: "S1", source: "live:get_vm" });
    expect(fixture.llm.toolRequests.length).toBeGreaterThan(0);

    await settledAnswer(h, events[0]?.data.answerId);
    const calls = (await h.audits()).filter((a) => a.tool === "get_vm");
    expect(calls.length).toBeGreaterThan(0);
    for (const e of calls) expect(e).toMatchObject({ via: "assistant" });
    expect(calls.map((e) => e.outcome)).toContain("succeeded");
  });
});
