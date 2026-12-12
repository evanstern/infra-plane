// T009: drafting a log query from a question (spec 061, research R5 and R6). A draft never calls
// the store; the LLM's JSON is validated; one retry, then "Could not read that question".
import { describe, expect, it } from "vitest";
import type { LogWorld } from "../src/app/logs/mapping.js";
import { createLogService } from "../src/app/logs/service.js";
import { GateError } from "../src/domain/plan.js";
import { PortError } from "../src/ports/errors.js";
import { createStubLlm } from "./support/stub-llm.js";
import { stubLogStore } from "./support/stub-log-store.js";

const NOW = new Date("2026-12-12T12:00:00.000Z");
const world: LogWorld = {
  nodes: ["pve-example-01"],
  vms: [{ vmid: 100, name: "vm-docker-example" }],
  hosts: [{ name: "docker-example-01", vmid: 100 }],
  stacks: [{ host: "docker-example-01", name: "photos" }],
  workloads: [],
  services: [{ name: "photos", placement: { stack: "photos" } }],
};
const reply = (o: object) => [JSON.stringify(o)];
const base = {
  kind: "logs",
  reading: "Errors from the photos service since 02:00.",
  entities: ["service:photos"],
  terms: ["error"],
  exclude: [],
  level: null,
  window: null,
  from: "2026-12-12T02:00:00.000Z",
  to: null,
  metric: null,
};

const setup = (answer: (m: readonly unknown[]) => readonly string[]) => {
  const store = stubLogStore();
  const llm = createStubLlm({ judge: () => answer([]).join("") });
  const svc = createLogService({
    store,
    world: async () => world,
    clock: () => NOW,
    llm,
    timezone: "Europe/Berlin",
  });
  return { store, llm, svc };
};
const errOf = async (p: Promise<unknown>): Promise<GateError> => {
  try {
    await p;
  } catch (e) {
    if (e instanceof GateError) return e;
    throw e;
  }
  throw new Error("expected a GateError");
};
const codeOf = async (p: Promise<unknown>): Promise<string | null> => {
  try {
    await p;
  } catch (e) {
    if (e instanceof GateError) return e.code;
    throw e;
  }
  return null;
};

describe("draft", () => {
  it("turns a question into the query fields and runs nothing", async () => {
    const { store, svc } = setup(() => reply(base));
    const d = await svc.draft({ question: "errors from the photos stack since 2 am" });
    expect(d).toEqual({
      question: "errors from the photos stack since 2 am",
      kind: "logs",
      query: {
        entities: ["service:photos"],
        terms: ["error"],
        from: "2026-12-12T02:00:00.000Z",
      },
      unplaced: [],
      reading: base.reading,
      metric: null,
    });
    expect(store.requests).toEqual([]);
  });

  it("tells the model the fields, the entity keys, the time and the zone, and to return JSON only", async () => {
    const { llm, svc } = setup(() => reply(base));
    await svc.draft({ question: "anything" });
    const system = llm.calls[0]?.messages.find((m) => m.role === "system")?.content ?? "";
    expect(system).toContain("JSON only");
    expect(system).toContain("2026-12-12T12:00:00.000Z");
    expect(system).toContain("Europe/Berlin");
    for (const k of [
      "service:photos",
      "stack:docker-example-01/photos",
      "vm:100",
      "node:pve-example-01",
    ])
      expect(system).toContain(k);
    for (const f of ["entities", "terms", "exclude", "level", "window", "from", "to"])
      expect(system).toContain(f);
    expect(llm.calls[0]?.messages.at(-1)?.content).toContain("anything");
  });

  it("lists at most 200 entity keys", async () => {
    const many: LogWorld = {
      ...world,
      services: Array.from({ length: 300 }, (_, i) => ({ name: `svc-${i}`, placement: null })),
    };
    const llm = createStubLlm({ judge: () => reply(base).join("") });
    const svc = createLogService({
      store: stubLogStore(),
      world: async () => many,
      clock: () => NOW,
      llm,
    });
    await svc.draft({ question: "q" });
    const system = llm.calls[0]?.messages[0]?.content ?? "";
    expect(system.match(/service:svc-/g)?.length).toBeLessThanOrEqual(200);
  });

  it("accepts JSON in a code fence and normalises times", async () => {
    const { svc } = setup(() => [
      "```json\n",
      JSON.stringify({ ...base, from: "2026-12-12T03:00:00+01:00" }),
      "\n```",
    ]);
    const d = await svc.draft({ question: "q" });
    expect(d.query.from).toBe("2026-12-12T02:00:00.000Z");
  });

  it("flags an entity the product cannot place and keeps it in the fields", async () => {
    const { svc } = setup(() => reply({ ...base, entities: ["service:photos", "service:ghost"] }));
    const d = await svc.draft({ question: "q" });
    expect(d.unplaced).toEqual(["service:ghost"]);
    expect(d.query.entities).toEqual(["service:photos", "service:ghost"]);
  });

  it("retries once on invalid output, then reads the question", async () => {
    let n = 0;
    const { llm, svc } = setup(() => (++n === 1 ? ["not json at all"] : reply(base)));
    const d = await svc.draft({ question: "q" });
    expect(d.kind).toBe("logs");
    expect(llm.calls).toHaveLength(2);
    expect(llm.calls[1]?.messages.at(-1)?.content).toContain("JSON");
  });

  it("fails with logs.draft_failed after two invalid answers", async () => {
    const { llm, svc } = setup(() => reply({ ...base, level: "loud" }));
    const err = await errOf(svc.draft({ question: "q" }));
    expect(err.code).toBe("logs.draft_failed");
    expect(err.message).toBe("Could not read that question.");
    expect(llm.calls).toHaveLength(2);
  });

  it("drafts a metric question as a pointer to the entity's metrics, not a log query", async () => {
    const { store, svc } = setup(() =>
      reply({
        ...base,
        kind: "metric",
        reading: "CPU of the VM.",
        entities: [],
        terms: [],
        metric: { entity: "vm:100", metric: "cpu" },
      }),
    );
    const d = await svc.draft({ question: "how is cpu on the docker vm" });
    expect(d).toMatchObject({
      kind: "metric",
      query: {},
      metric: { entity: "vm:100", metric: "cpu" },
      unplaced: [],
    });
    expect(store.requests).toEqual([]);
  });

  it("flags a metric entity it cannot place; a metric draft without a metric is invalid", async () => {
    const { svc } = setup(() =>
      reply({ ...base, kind: "metric", metric: { entity: "vm:999", metric: "disk" } }),
    );
    expect((await svc.draft({ question: "q" })).unplaced).toEqual(["vm:999"]);
    const bad = setup(() => reply({ ...base, kind: "metric", metric: null }));
    expect(await codeOf(bad.svc.draft({ question: "q" }))).toBe("logs.draft_failed");
  });

  it("says so when the model is unreachable or absent, without a store request", async () => {
    const store = stubLogStore();
    const down = createStubLlm({
      judge: () => {
        throw new PortError("Unreachable", "down");
      },
    });
    const svc = createLogService({ store, world: async () => world, clock: () => NOW, llm: down });
    const err = await errOf(svc.draft({ question: "q" }));
    expect(err.code).toBe("logs.draft_failed");
    expect(err.message).toContain("language model");
    expect(err.message).toContain("could not be reached");
    const none = createLogService({ store, world: async () => world, clock: () => NOW });
    expect(none.draftAvailable).toBe(false);
    expect(await codeOf(none.draft({ question: "q" }))).toBe("logs.draft_failed");
    expect(store.requests).toEqual([]);
  });
});
