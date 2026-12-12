// Spec 082 over HTTP: GET /api/engines and GET /api/engines/:engine (operator session, audited
// once, read-only), the engines the demo wiring registers, the state a failing engine reaches, and
// the rule that no URL, token or header is ever on the wire or in a stored engine call.
import {
  conversationViewSchema,
  engineDetailSchema,
  engineListSchema,
} from "@infra-plane/contracts";
import type { EngineRegistration } from "@infra-plane/core";
import { createFakeSource } from "@infra-plane/source-fake";
import { createMcpSource } from "@infra-plane/source-mcp";
import { createFakeMcpServer } from "@infra-plane/source-mcp/fake";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withEngines } from "../src/engines-wiring.js";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";
import { parseSse, qaFixture, settledAnswer } from "./qa-support.js";

const TOKEN = "tok-secret-engine-123456";
const URL_HOST = "kb-secret-host.example.internal";

let demo: Harness;
let plain: Harness;
let wired: Harness;
beforeAll(async () => {
  demo = await startHarness({ configEnv: { IP_LLM_KIND: "fake", IP_FAKE_SOURCE: "true" } });
  plain = await startHarness();

  // Two engines of one adapter built over the real MCP adapter, with a URL and a token set. One
  // answers over an in-process server; the other cannot connect and its failure carries both.
  const fake = createFakeMcpServer();
  const up = createMcpSource({
    name: "kb",
    url: `https://${URL_HOST}/mcp`,
    token: TOKEN,
    personal: false,
    transport: () => fake.transport(),
  });
  const down = createMcpSource({
    name: "kb-down",
    url: `https://${URL_HOST}/mcp`,
    token: TOKEN,
    personal: false,
    transport: () => {
      throw new Error(`cannot connect to https://${URL_HOST}/mcp with ${TOKEN}`);
    },
  });
  const fixture = qaFixture();
  const docs = createFakeSource({
    name: "docs",
    items: [
      {
        id: "runbook",
        title: "Restore runbook",
        content: "Restores take ten minutes to complete.",
      },
    ],
  });
  const engines: EngineRegistration[] = [
    { name: "docs", adapter: "akashic", port: docs },
    { name: "kb", adapter: "source-mcp", port: up },
    { name: "kb-down", adapter: "source-mcp", port: down },
  ];
  wired = await startHarness({
    qa: {
      ...fixture.qa,
      sources: [docs, up, down, fixture.live],
      engines,
    },
  });
});
afterAll(async () => {
  await demo.close();
  await plain.close();
  await wired.close();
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

const ask = async (hh: Harness, op: Operator, question: string) => {
  const res = await call(hh, op, "POST", "/api/qa/turns", { question });
  expect(res.status).toBe(200);
  const turn = parseSse(await res.text())[0]?.data as { answerId: string; conversationId: string };
  await settledAnswer(hh, turn.answerId);
  return turn;
};

describe("GET /api/engines", () => {
  it("refuses a missing session and an agent key", async () => {
    expect((await demo.app.request("/api/engines")).status).toBe(401);
    expect((await demo.app.request("/api/engines/docs")).status).toBe(401);
    const agent = await demo.app.request("/api/engines", {
      headers: { authorization: "Bearer not-a-real-key" },
    });
    expect(agent.status).toBe(401);
  });

  it("lists nothing when no engine is configured, and 404s a name", async () => {
    const op = await signInOperator(plain);
    const list = engineListSchema.parse(
      await (await call(plain, op, "GET", "/api/engines")).json(),
    );
    expect(list).toEqual({ engines: [], adapters: 0 });
    expect((await call(plain, op, "GET", "/api/engines/docs")).status).toBe(404);
  });

  it("lists the demo's two engines of two adapters, and never a built-in source", async () => {
    const op = await signInOperator(demo);
    const before = (await demo.audits()).length;
    const list = engineListSchema.parse(await (await call(demo, op, "GET", "/api/engines")).json());
    expect(list.engines.map((e) => [e.name, e.adapter, e.personal, e.state])).toEqual([
      ["docs", "akashic", false, "not-searched"],
      ["notes", "source-mcp", true, "not-searched"],
    ]);
    expect(list.adapters).toBe(2);
    const names = list.engines.map((e) => e.name);
    for (const builtIn of ["hypervisor", "history", "backups", "runtime", "health", "storage"]) {
      expect(names).not.toContain(builtIn);
    }
    const gets = (await demo.audits())
      .slice(before)
      .filter((e) => e.tool === "engines.list" && e.outcome === "succeeded");
    expect(gets).toHaveLength(1);
  });

  it("records the calls a question makes, so state, latency and citations follow", async () => {
    const op = await signInOperator(demo);
    await ask(demo, op, "Where is my spare disk kept?");
    const list = engineListSchema.parse(await (await call(demo, op, "GET", "/api/engines")).json());
    const notes = list.engines.find((e) => e.name === "notes");
    expect(notes?.state).toBe("reachable");
    expect(notes?.lastSearch?.outcome).toBe("ok");
    expect(notes?.citations.count).toBeGreaterThanOrEqual(1);
    expect(notes?.citations.answersCiting).toBeGreaterThanOrEqual(1);
    const detail = engineDetailSchema.parse(
      await (await call(demo, op, "GET", "/api/engines/notes")).json(),
    );
    expect(detail.capabilities.map((c) => c.id)).toEqual(["search", "fetch", "versions"]);
    expect(detail.capabilities.find((c) => c.id === "versions")?.state).toBe("in-part");
    expect(detail.latency.searches).toBeGreaterThanOrEqual(1);
    expect(detail.runsOn).toBeNull();
  });

  it("is searched for a plain question with no opt-in on the request or the view", async () => {
    const op = await signInOperator(demo);
    const { conversationId } = await ask(demo, op, "Where is my spare disk kept?");
    const view = conversationViewSchema.parse(
      await (
        await call(demo, op, "GET", `/api/qa/conversations/${encodeURIComponent(conversationId)}`)
      ).json(),
    );
    expect(view.turns[0]?.sources.searched).toContain("notes");
    expect(view.turns[0]?.sources).not.toHaveProperty("optedIn");
  });
});

describe("no URL, token or header appears", () => {
  it("in any engine response, or in a stored engine call, even after failures", async () => {
    const op = await signInOperator(wired);
    // Several questions: `kb-down` fails each time, `kb` and `docs` answer.
    for (let i = 0; i < 3; i++) await ask(wired, op, `How long do restores take? ${i}`);

    const bodies: string[] = [];
    const list = await (await call(wired, op, "GET", "/api/engines")).text();
    bodies.push(list);
    for (const name of ["docs", "kb", "kb-down"]) {
      const res = await call(wired, op, "GET", `/api/engines/${name}`);
      expect(res.status).toBe(200);
      bodies.push(await res.text());
    }
    const parsed = engineListSchema.parse(JSON.parse(list));
    // The failing engine reached `unreachable` from its three recorded failed searches.
    expect(parsed.engines.find((e) => e.name === "kb-down")?.state).toBe("unreachable");
    expect(parsed.engines.find((e) => e.name === "kb")?.state).toBe("reachable");
    expect(parsed.engines.find((e) => e.name === "docs")?.state).toBe("reachable");

    // The stored calls carry a short code, never the text of an error.
    const stored = await wired.store.query("engine-call", {}, { limit: 500 });
    expect(stored.items.length).toBeGreaterThan(0);
    bodies.push(JSON.stringify(stored.items));

    for (const body of bodies) {
      expect(body).not.toContain(TOKEN);
      expect(body).not.toContain(URL_HOST);
      expect(body).not.toMatch(/https?:\/\//i);
      expect(body).not.toMatch(/authorization|bearer/i);
    }
  });
});

describe("withEngines", () => {
  it("is idempotent and leaves built-in sources unobserved", () => {
    const fixture = qaFixture();
    const docs = fixture.docs;
    const once = withEngines(
      { ...fixture.qa, engines: [{ name: "docs", adapter: "akashic", port: docs }] },
      { store: demo.store, clock: demo.clock },
    );
    expect(once.engineService).toBeDefined();
    expect(withEngines(once, { store: demo.store, clock: demo.clock })).toBe(once);
    expect(once.sources[0]).not.toBe(docs);
    expect(once.sources[1]).toBe(fixture.live);
  });
});
