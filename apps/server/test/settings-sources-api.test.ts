// Spec 071 T005 over HTTP: GET /api/settings/sources (operator session, audited once, read-only)
// and the answer view's `optedIn`.
import { conversationViewSchema, sourceSettingsListSchema } from "@infra-plane/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";
import { parseSse, settledAnswer } from "./qa-support.js";

let h: Harness;
let plain: Harness;
beforeAll(async () => {
  h = await startHarness({ configEnv: { IP_LLM_KIND: "fake", IP_FAKE_SOURCE: "true" } });
  plain = await startHarness();
});
afterAll(async () => {
  await h.close();
  await plain.close();
});

interface Operator {
  readonly cookie: string;
  readonly csrf: string;
}
const signInOperator = async (hh: Harness): Promise<Operator> => {
  const r = await signIn(hh, "operator@example.internal");
  if (!r.cookie) throw new Error("no session cookie");
  const ctx = await hh.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${r.cookie}` },
  });
  return { cookie: r.cookie, csrf: ((await ctx.json()) as { csrfToken: string }).csrfToken };
};
const call = (hh: Harness, op: Operator, method: string, path: string, json?: unknown) => {
  const headers = new Headers({
    cookie: `ip_session=${op.cookie}`,
    origin: ORIGIN,
    "x-csrf-token": op.csrf,
  });
  if (json !== undefined) headers.set("content-type", "application/json");
  return hh.app.request(path, {
    method,
    headers,
    body: json === undefined ? null : JSON.stringify(json),
  });
};

const ask = async (op: Operator, personalSources: boolean | undefined) => {
  const res = await call(h, op, "POST", "/api/qa/turns", {
    question: "Where is my spare disk kept?",
    ...(personalSources === undefined ? {} : { personalSources }),
  });
  expect(res.status).toBe(200);
  const turn = parseSse(await res.text())[0]?.data as { answerId: string; conversationId: string };
  await settledAnswer(h, turn.answerId);
  return turn;
};

describe("GET /api/settings/sources", () => {
  it("refuses a missing session and an agent key", async () => {
    expect((await h.app.request("/api/settings/sources")).status).toBe(401);
    const agent = await h.app.request("/api/settings/sources", {
      headers: { authorization: "Bearer not-a-real-key" },
    });
    expect(agent.status).toBe(401);
  });

  it("lists nothing when no MCP source is configured", async () => {
    const op = await signInOperator(plain);
    const list = sourceSettingsListSchema.parse(
      await (await call(plain, op, "GET", "/api/settings/sources")).json(),
    );
    expect(list.sources).toEqual([]);
  });

  it("lists the demo notes: personal, as-indexed, never searched, then ok; one audit per call", async () => {
    const op = await signInOperator(h);
    const before = (await h.audits()).length;
    const first = sourceSettingsListSchema.parse(
      await (await call(h, op, "GET", "/api/settings/sources")).json(),
    );
    expect(first.sources).toEqual([
      {
        name: "notes",
        kind: "document",
        personal: true,
        versionBasis: "as-indexed",
        lastOutcome: "never",
        lastAt: null,
      },
    ]);
    // A question with the toggle off does not search it.
    await ask(op, undefined);
    const still = sourceSettingsListSchema.parse(
      await (await call(h, op, "GET", "/api/settings/sources")).json(),
    );
    expect(still.sources[0]?.lastOutcome).toBe("never");

    await ask(op, true);
    const after = sourceSettingsListSchema.parse(
      await (await call(h, op, "GET", "/api/settings/sources")).json(),
    );
    expect(after.sources[0]?.lastOutcome).toBe("ok");
    expect(after.sources[0]?.lastAt).not.toBeNull();
    // Nothing of the entry's URL or token is on the wire.
    expect(JSON.stringify(after)).not.toMatch(/https?:|token/i);

    const gets = (await h.audits())
      .slice(before)
      .filter((e) => e.tool === "settings.sources.list" && e.outcome === "succeeded");
    expect(gets).toHaveLength(3);
  });
});

describe("the answer view's optedIn", () => {
  it("is empty by default and names the personal sources when switched on", async () => {
    const op = await signInOperator(h);
    for (const [flag, expected] of [
      [undefined, []],
      [true, ["notes"]],
    ] as const) {
      const { conversationId } = await ask(op, flag);
      const view = conversationViewSchema.parse(
        await (
          await call(h, op, "GET", `/api/qa/conversations/${encodeURIComponent(conversationId)}`)
        ).json(),
      );
      expect(view.turns[0]?.sources.optedIn).toEqual(expected);
    }
  });
});
