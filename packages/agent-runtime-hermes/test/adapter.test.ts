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
    // Seq: chainIndex * 10M + (payload seq + 1) * 10 + k; a held text takes its closing frame's seq.
    expect(events.map((e) => [e.seq, e.type])).toEqual([
      [1, "status"],
      [30, "message"], // closed by tool.started (payload seq 2 -> 30; the text is k=0)
      [31, "tool.started"],
      [40, "tool.completed"],
      [60, "message"], // closed by run.completed (payload seq 5)
      [9_999_990, "status"],
    ]);
    expect(events[1]).toMatchObject({ text: "Reading the state." });
    expect(events[2]).toMatchObject({ name: "get_vm", arguments: { vmid: 101 } });
    expect(events[3]).toMatchObject({ summary: "state read", arguments: { vmid: 101 } });
    expect(events[5]).toMatchObject({ state: "completed" });
    expect(cursor).toBe(9_999_990);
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
      [30, "message"], // frames without a payload seq use their stream position
      [31, "tool.started"],
    ]);
    expect(next.events[0]).toMatchObject({ text: "Partial" });
    expect(next.cursor).toBe(31);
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

describe("true wire shape (spec 060)", () => {
  const sa =
    (state = "completed"): Handler =>
    (c) =>
      c.path.endsWith("/events")
        ? { chunks: [fixture("events-session-authority.sse")] }
        : { body: fixture(`run-${state}.json`) };

  it("shows previews: JSON as arguments, text as { preview }, failed errors, empty results", async () => {
    const { events } = await setup(sa()).rt.events("r");
    const tools = events.filter((e) => e.type === "tool.started" || e.type === "tool.completed");
    expect(tools[0]).toMatchObject({
      type: "tool.started",
      arguments: { preview: "plan a reboot" },
    });
    expect(tools[1]).toMatchObject({
      type: "tool.completed",
      summary: "",
      arguments: { preview: "plan a reboot" },
    });
    expect(tools[3]).toMatchObject({ type: "tool.completed", summary: "failed: not found" });
    const report = await setup((c) =>
      c.path.endsWith("/events")
        ? { chunks: [fixture("events-report.sse")] }
        : { body: fixture("run-completed.json") },
    ).rt.events("r");
    expect(report.events[2]).toMatchObject({ arguments: { vmid: 101 } });
    expect(report.events[3]).toMatchObject({ summary: "state read" });
  });

  it("an already_streamed interim adds no message; replay.truncated is ignored", async () => {
    const { events } = await setup(sa()).rt.events("r");
    const messages = events
      .filter((e) => e.type === "message")
      .map((e) => (e as { text: string }).text);
    expect(messages).toEqual(["Done.", "Checking."]);
  });

  it("an empty preview in session-authority mode yields no plan event", async () => {
    const { events } = await setup(sa()).rt.events("r");
    expect(events.some((e) => e.type === "plan.proposed")).toBe(false);
  });

  it("keeps Hermes' own approval status and adds no end status for it", async () => {
    const { events } = await setup((c) =>
      c.path.endsWith("/events")
        ? { chunks: [fixture("events-plan.sse")] }
        : { body: fixture("run-waiting.json") },
    ).rt.events("r");
    const states = events
      .filter((e) => e.type === "status")
      .map((e) => (e as { state: string }).state);
    expect(states).toEqual(["working", "input-required"]);
  });

  it("derives seq from the payload, so a dropped stream head keeps the later seq", async () => {
    const tail = 'id: 7\ndata: {"event":"tool.started","seq":7,"tool":"t","preview":"p"}\n\n';
    const { rt } = setup((c) =>
      c.path.endsWith("/events")
        ? { chunks: ['data: {"event":"replay.truncated"}\n\n', tail] }
        : { body: fixture("run-running.json") },
    );
    const { events, cursor } = await rt.events("r");
    expect(events.map((e) => [e.seq, e.type])).toEqual([
      [1, "status"],
      [80, "tool.started"],
    ]);
    expect(cursor).toBe(80);
  });
});

describe("default mode capture (Hermes v1.0.2)", () => {
  it("empty previews give empty arguments and an empty summary", async () => {
    const { events } = await setup((c) =>
      c.path.endsWith("/events")
        ? { chunks: [fixture("events-default-mode.sse")] }
        : { body: fixture("run-completed.json") },
    ).rt.events("r");
    expect(events.map((e) => [e.seq, e.type])).toEqual([
      [1, "status"],
      [20, "message"],
      [21, "tool.started"],
      [30, "tool.completed"],
      [50, "message"],
      [9_999_990, "status"],
    ]);
    expect(events[2]).toMatchObject({ name: "mcp__infra_plane__plan_change", arguments: {} });
    expect(events[3]).toMatchObject({ summary: "", arguments: {} });
  });

  it("maps a queued run to working", async () => {
    const { rt } = setup(() => ({ body: '{"run_id":"r","status":"queued"}' }));
    expect((await rt.get("r")).state).toBe("working");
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
    // By session, never by previous_response_id (spec 060 D4).
    expect(posts[0]?.body).toEqual({ input: "plan approved", session_id: "sess_1" });
    // The same resume retried carries the same idempotency key.
    await rt.resume("run_1", "plan approved");
    expect(posts[1]?.headers["idempotency-key"]).toBe(posts[0]?.headers["idempotency-key"]);
  });

  it("reads events across the chain with one running seq", async () => {
    const { rt } = setup(backend().handler);
    const { events, cursor } = await rt.events("run_1~run_2");
    const seqs = events.map((e) => e.seq);
    expect([...seqs].sort((a, b) => a - b)).toEqual(seqs);
    expect(new Set(seqs).size).toBe(seqs.length);
    expect(seqs[seqs.length - 1]).toBe(10_000_001); // run_2's start status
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
    expect(cursor).toBe(10_000_001);
    // Reading the old ref gives the same prefix, so a stored cursor carries over.
    const old = await rt.events("run_1");
    expect(events.slice(0, old.events.length)).toEqual(old.events);
    expect((await rt.get("run_1~run_2")).state).toBe("working");
  });

  it("falls back to the first run id of the chain when the status has no session id", async () => {
    const posts: Call[] = [];
    const { rt } = setup((c) => {
      if (c.method === "POST") {
        posts.push(c);
        return { body: '{"run_id":"run_3","status":"started"}' };
      }
      const id = c.path.split("/")[3] ?? "";
      return {
        body: JSON.stringify({ run_id: id, status: id === "run_3" ? "running" : "completed" }),
      };
    });
    await rt.resume("run_1~run_2", "go on");
    expect(posts[0]?.body).toEqual({ input: "go on", session_id: "run_1" });
  });

  it("keeps the events of a resumed run after the first stream is gone (late resume)", async () => {
    // run_1's stream was dropped by Hermes (404); its cursor was already past its own events.
    const { rt } = setup((c) => {
      const id = c.path.split("/")[3] ?? "";
      if (c.path.endsWith("/events")) {
        return id === "run_1"
          ? { status: 404 }
          : { chunks: ['id: 0\ndata: {"event":"message.delta","seq":0,"delta":"Applied."}\n\n'] };
      }
      return {
        body: JSON.stringify({ run_id: id, status: id === "run_1" ? "completed" : "completed" }),
      };
    });
    const before = await rt.events("run_1");
    const after = await rt.events("run_1~run_2", before.cursor);
    expect(after.events.map((e) => e.type)).toEqual(["status", "message", "status"]);
    expect(after.events.every((e) => e.seq > before.cursor)).toBe(true);
    expect(after.cursor).toBeGreaterThan(before.cursor);
    // A cursor ahead of everything is never lowered.
    expect((await rt.events("run_1~run_2", 99_999_999)).cursor).toBe(99_999_999);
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
