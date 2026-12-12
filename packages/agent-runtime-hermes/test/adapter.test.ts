import { PortError, type PortErrorCode } from "@infra-plane/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createHermesAgentRuntime, decodeRef, encodeRef } from "../src/index.js";
import { BASE, type Call, fixture, type Handler, makeFetch } from "./helpers.js";

const NOW = new Date("2026-12-11T10:00:00Z");
const clock = () => NOW;

const setup = (handler: Handler, extra: { readWindowMs?: number } = {}) => {
  const { fetch, calls } = makeFetch(handler);
  const rt = createHermesAgentRuntime({
    baseUrl: `${BASE}/`,
    apiKey: "test-key",
    fetch,
    clock,
    ...extra,
  });
  return { rt, calls };
};

const run =
  (name: string): Handler =>
  (c) =>
    c.path.endsWith("/events") ? { chunks: [] } : { body: fixture(`run-${name}.json`) };

const codeOf = async (p: Promise<unknown>): Promise<PortErrorCode | null> =>
  p.then(
    () => null,
    (e: unknown) => (e instanceof PortError ? e.code : null),
  );

afterEach(() => vi.useRealTimers());

describe("status mapping", () => {
  const cases: [string, string][] = [
    ["started", "working"],
    ["running", "working"],
    ["stopping", "working"],
    ["unknown", "working"],
    ["waiting", "input-required"],
    ["completed", "completed"],
    ["failed", "failed"],
    ["interrupted", "failed"],
    ["cancelled", "canceled"],
  ];
  for (const [file, state] of cases) {
    it(`${file} -> ${state}`, async () => {
      const { rt } = setup(run(file));
      const s = await rt.get("run_example_1");
      expect(s.state).toBe(state);
      expect(s.ref).toBe("run_example_1");
    });
  }

  it("gives the output only once the run is not working", async () => {
    expect((await setup(run("completed")).rt.get("r")).result).toBe("Nothing needs a change.");
    expect((await setup(run("running")).rt.get("r")).result).toBeNull();
  });

  it("adds a note event while the status is unknown", async () => {
    const { rt } = setup(run("unknown"));
    const { events } = await rt.events("r");
    expect(events.map((e) => e.type)).toEqual(["status", "message"]);
  });
});

describe("requests", () => {
  it("submits with the bearer key, the idempotency key and the context", async () => {
    const { rt, calls } = setup((c) =>
      c.method === "POST"
        ? { body: fixture("submit-ok.json") }
        : { body: fixture("run-started.json") },
    );
    const s = await rt.submit("Check it", { contextIds: ["vm:101"] }, "key-1");
    expect(s).toMatchObject({ ref: "run_example_1", state: "working" });
    const post = calls[0] as Call;
    expect(post).toMatchObject({ method: "POST", path: "/v1/runs" });
    expect(post.headers.authorization).toBe("Bearer test-key");
    expect(post.headers["idempotency-key"]).toBe("key-1");
    expect(post.body).toMatchObject({ input: "Check it" });
    expect(JSON.stringify(post.body)).toContain("vm:101");
  });

  it("treats a keyed replay (202, replayed header) as the same run", async () => {
    const { rt } = setup((c) =>
      c.method === "POST"
        ? {
            status: 202,
            headers: { "idempotency-replayed": "true" },
            body: fixture("submit-ok.json"),
          }
        : { body: fixture("run-running.json") },
    );
    const a = await rt.submit("t", { contextIds: [] }, "k");
    const b = await rt.submit("t", { contextIds: [] }, "k");
    expect(b.ref).toBe(a.ref);
  });

  it("sends no auth header without a key", async () => {
    const { fetch, calls } = makeFetch(() => ({ body: fixture("run-running.json") }));
    await createHermesAgentRuntime({ baseUrl: BASE, fetch }).get("r");
    expect((calls[0] as Call).headers.authorization).toBeUndefined();
  });

  it("reads capabilities", async () => {
    const { rt, calls } = setup(() => ({ body: fixture("capabilities.json") }));
    expect(await rt.probe()).toEqual({ features: { runs: true, sse: true, stop: true } });
    expect((calls[0] as Call).path).toBe("/v1/capabilities");
    expect(rt.capabilities()).toEqual({ stream: false, cancel: true, resume: true });
    expect(rt.kind).toBe("hermes");
  });
});

describe("cancel", () => {
  it("stops a live run and reports the settled status", async () => {
    let stopped = false;
    const { rt, calls } = setup((c) => {
      if (c.path.endsWith("/stop")) {
        stopped = true;
        return { body: '{"status":"stopping"}' };
      }
      return { body: fixture(stopped ? "run-cancelled.json" : "run-running.json") };
    });
    expect((await rt.cancel("run_example_1")).state).toBe("canceled");
    expect(calls.some((c) => c.method === "POST" && c.path === "/v1/runs/run_example_1/stop")).toBe(
      true,
    );
  });

  it("leaves a finished run alone", async () => {
    const { rt, calls } = setup(run("completed"));
    expect((await rt.cancel("r")).state).toBe("completed");
    expect(calls.every((c) => c.method === "GET")).toBe(true);
  });
});

describe("events", () => {
  const stream =
    (file: string, state = "running"): Handler =>
    (c) =>
      c.path.endsWith("/events")
        ? { chunks: [fixture(file)] }
        : { body: fixture(`run-${state}.json`) };

  it("coalesces deltas and maps tools, keepalives skipped", async () => {
    const { rt } = setup(stream("events-report.sse", "completed"));
    const { events, cursor } = await rt.events("r");
    expect(events.map((e) => [e.seq, e.type])).toEqual([
      [1, "status"],
      [2, "message"],
      [3, "tool.started"],
      [4, "tool.completed"],
      [5, "message"],
      [6, "status"],
    ]);
    expect(events[1]).toMatchObject({ text: "Reading the state." });
    expect(events[2]).toMatchObject({ name: "get_vm", arguments: { vmid: 101 } });
    expect(events[3]).toMatchObject({ summary: "state read", arguments: { vmid: 101 } });
    expect(events[5]).toMatchObject({ state: "completed" });
    expect(cursor).toBe(6);
  });

  it("holds an open delta back while the run is working, with a stable cursor", async () => {
    const chunks = [
      'event: message.delta\ndata: {"delta": "Par"}\n\nevent: message.delta\ndata: {"delta": "tial"}\n\n',
    ];
    const { rt } = setup((c) =>
      c.path.endsWith("/events") ? { chunks } : { body: fixture("run-running.json") },
    );
    const first = await rt.events("r");
    expect(first.events.map((e) => e.type)).toEqual(["status"]);
    chunks.length = 0;
    chunks.push(
      'event: message.delta\ndata: {"delta": "Par"}\n\nevent: message.delta\ndata: {"delta": "tial"}\n\nevent: tool.started\ndata: {"tool":"t"}\n\n',
    );
    const next = await rt.events("r", first.cursor);
    expect(next.events.map((e) => [e.seq, e.type])).toEqual([
      [2, "message"],
      [3, "tool.started"],
    ]);
    expect(next.events[0]).toMatchObject({ text: "Partial" });
  });

  it("emits plan.proposed from a plan_change result and then input-required", async () => {
    const { rt } = setup(stream("events-plan.sse", "waiting"));
    const { events } = await rt.events("r");
    expect(events.map((e) => e.type)).toEqual([
      "status",
      "tool.started",
      "tool.completed",
      "plan.proposed",
      "status",
    ]);
    expect(events[3]).toMatchObject({ planId: "urn:infra-plane:plan:01EXAMPLE" });
    expect(events[4]).toMatchObject({ state: "input-required" });
  });

  it("ignores unknown event types and tolerates missing fields", async () => {
    const { rt } = setup(stream("events-unknown.sse", "failed"));
    const { events } = await rt.events("r");
    expect(events.map((e) => e.type)).toEqual([
      "status",
      "message",
      "message",
      "tool.completed",
      "status",
    ]);
    expect(events[1]).toMatchObject({ text: "Working on it." });
    expect(events[3]).toMatchObject({ name: "tool", arguments: {}, summary: "" });
    expect(events[4]).toMatchObject({ state: "failed" });
  });

  it("is the same across chunkings of the stream", async () => {
    const text = fixture("events-report.sse");
    const whole = await setup((c) =>
      c.path.endsWith("/events") ? { chunks: [text] } : { body: fixture("run-completed.json") },
    ).rt.events("r");
    const bytes = await setup((c) =>
      c.path.endsWith("/events") ? { chunks: [...text] } : { body: fixture("run-completed.json") },
    ).rt.events("r");
    expect(bytes).toEqual(whole);
  });

  it("stops reading an open stream at the window", async () => {
    vi.useFakeTimers();
    const { rt } = setup(
      (c) =>
        c.path.endsWith("/events")
          ? { chunks: ['event: tool.started\ndata: {"tool":"t"}\n\nevent: tool.comp'], open: true }
          : { body: fixture("run-running.json") },
      { readWindowMs: 50 },
    );
    const p = rt.events("r");
    await vi.advanceTimersByTimeAsync(60);
    const { events } = await p;
    expect(events.map((e) => e.type)).toEqual(["status", "tool.started"]);
  });

  it("survives a run whose stream is gone", async () => {
    const { rt } = setup((c) =>
      c.path.endsWith("/events") ? { status: 404 } : { body: fixture("run-completed.json") },
    );
    const { events } = await rt.events("r");
    expect(events.map((e) => e.type)).toEqual(["status", "status"]);
  });
});

describe("resume chain", () => {
  const backend = (): { handler: Handler; posts: Call[] } => {
    const posts: Call[] = [];
    const states: Record<string, string> = { run_1: "completed", run_2: "running" };
    const handler: Handler = (c) => {
      if (c.method === "POST") {
        posts.push(c);
        return { body: '{"run_id":"run_2","status":"started"}' };
      }
      const id = c.path.split("/")[3] ?? "";
      if (c.path.endsWith("/events")) {
        return {
          chunks: [
            id === "run_1"
              ? fixture("events-plan.sse")
              : 'event: message.delta\ndata: {"delta":"Applied."}\n\n',
          ],
        };
      }
      return {
        body: JSON.stringify({
          run_id: id,
          status: states[id],
          session_id: "sess_1",
          output: null,
        }),
      };
    };
    return { handler, posts };
  };

  it("continues a finished run as a new Hermes run and extends the ref", async () => {
    const { handler, posts } = backend();
    const { rt } = setup(handler);
    const s = await rt.resume("run_1", "plan approved");
    expect(s).toMatchObject({ ref: "run_1~run_2", state: "working" });
    expect(posts[0]?.body).toMatchObject({
      input: "plan approved",
      previous_response_id: "run_1",
      session_id: "sess_1",
    });
    // The same resume retried carries the same idempotency key.
    await rt.resume("run_1", "plan approved");
    expect(posts[1]?.headers["idempotency-key"]).toBe(posts[0]?.headers["idempotency-key"]);
  });

  it("reads events across the chain with one running seq", async () => {
    const { rt } = setup(backend().handler);
    const { events, cursor } = await rt.events("run_1~run_2");
    expect(events.map((e) => e.seq)).toEqual(events.map((_, i) => i + 1));
    expect(events.map((e) => e.type)).toEqual([
      "status", // run_1 working
      "tool.started",
      "tool.completed",
      "plan.proposed",
      "status", // approval.request: input-required
      "status", // run_1 turn over: completed
      "status", // run_2 working
    ]);
    expect(events.filter((e) => e.type === "plan.proposed")).toHaveLength(1);
    expect(cursor).toBe(events.length);
    // Reading the old ref gives the same prefix, so a stored cursor carries over.
    const old = await rt.events("run_1");
    expect(events.slice(0, old.events.length)).toEqual(old.events);
    expect((await rt.get("run_1~run_2")).state).toBe("working");
  });

  it("refuses to resume a run that is not finished", async () => {
    const { rt } = setup(run("running"));
    expect(await codeOf(rt.resume("r", "x"))).toBe("Conflict");
    expect(await codeOf(setup(run("failed")).rt.resume("r", "x"))).toBe("Conflict");
  });

  it("round-trips refs", () => {
    expect(decodeRef(encodeRef(["a~b", "c/d"]))).toEqual(["a~b", "c/d"]);
    expect(() => decodeRef("a~")).toThrow(PortError);
  });
});

describe("errors", () => {
  const cases: [number, PortErrorCode][] = [
    [401, "Forbidden"],
    [403, "Forbidden"],
    [404, "NotFound"],
    [409, "Conflict"],
    [422, "Invalid"],
    [429, "Unreachable"],
    [503, "Unreachable"],
  ];
  for (const [status, code] of cases) {
    it(`maps HTTP ${status} to ${code}`, async () => {
      const { rt } = setup(() => ({ status, body: '{"error":"x"}' }));
      expect(await codeOf(rt.get("r"))).toBe(code);
      expect(await codeOf(rt.events("r"))).toBe(code);
    });
  }

  it("maps a network failure to Unreachable, without the key in the message", async () => {
    const rt = createHermesAgentRuntime({
      baseUrl: BASE,
      apiKey: "secret-key",
      fetch: (async () => {
        throw new TypeError("connect failed secret-key");
      }) as typeof fetch,
    });
    const err = await rt.get("r").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PortError);
    expect((err as PortError).code).toBe("Unreachable");
    expect((err as PortError).message).not.toContain("secret-key");
  });

  it("rejects an unknown or malformed ref as NotFound", async () => {
    const { rt, calls } = setup(run("running"));
    expect(await codeOf(rt.get("a~"))).toBe("NotFound");
    expect(calls).toHaveLength(0);
  });
});
