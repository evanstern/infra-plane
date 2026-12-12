import { isAgentRunFinal, PortError } from "@infra-plane/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createOpenClawAgentRuntime, type OpenClawAgentRuntime } from "../src/index.js";
import { type Harness, startFixture } from "./helpers.js";

let h: Harness;
const made: OpenClawAgentRuntime[] = [];
beforeEach(async () => {
  h = await startFixture();
});
afterEach(async () => {
  for (const r of made.splice(0)) await r.close();
  await h.close();
});

const rt = (over: Record<string, unknown> = {}): OpenClawAgentRuntime => {
  const r = createOpenClawAgentRuntime({
    ...h.options,
    connectTimeoutMs: 2000,
    requestTimeoutMs: 2000,
    ...over,
  });
  made.push(r);
  return r;
};
const ctx = { contextIds: ["vm:101"] };

const drive = async (r: OpenClawAgentRuntime, ref: string) => {
  let s = await r.get(ref);
  for (let i = 0; i < 20 && !isAgentRunFinal(s.state); i++) s = await r.get(ref);
  return s;
};

describe("submit", () => {
  it("opens a session as the agent and sends the task with its context", async () => {
    const r = rt();
    const s = await r.submit("Check vm-example-01", ctx, "key-1");
    expect(s.state).toBe("submitted");
    expect(s.ref).toMatch(/^infra-plane-[0-9a-f]{32}$/);
    const session = h.fixture.sessions.get(s.ref);
    expect(session?.agentId).toBe("agent-example");
    expect(session?.messages[0]?.content).toBe("Check vm-example-01\n\nThis run is about: vm:101.");
    expect(h.fixture.requests).toEqual([
      "connect",
      "sessions.create",
      "sessions.messages.subscribe",
      "chat.send",
    ]);
  });

  it("does not derive the ref from anything but the key, and never sends the raw key", async () => {
    const s = await rt().submit("t", ctx, "secret-looking-key");
    expect(s.ref).not.toContain("secret-looking-key");
    expect(
      JSON.stringify([...h.fixture.sessions.values()].map((x) => [...x.sent.keys()])),
    ).not.toContain("secret-looking-key");
  });

  it("a replay, even from a fresh adapter (a restart), starts no second turn", async () => {
    const a = await rt().submit("t", ctx, "same");
    const b = await rt().submit("t", ctx, "same");
    expect(b.ref).toBe(a.ref);
    expect(h.fixture.sessions.get(a.ref)?.runs).toHaveLength(1);
  });
});

describe("events (spec 079 story 2)", () => {
  it("streams tool and message events, then completes", async () => {
    const r = rt();
    const { ref } = await r.submit("Check", ctx, "k");
    const s = await drive(r, ref);
    expect(s).toEqual({
      ref,
      state: "completed",
      result: "Checked vm:101: nothing needs a change.",
    });
    const { events } = await r.events(ref);
    expect(events.map((e) => e.type)).toEqual([
      "status",
      "status",
      "tool.started",
      "tool.completed",
      "message",
      "status",
    ]);
    expect(events[2]).toMatchObject({
      type: "tool.started",
      name: "get_vm",
      arguments: { vmid: 101 },
    });
    expect(events[3]).toMatchObject({
      type: "tool.completed",
      name: "get_vm",
      arguments: { vmid: 101 },
      summary: '{"vmid":101,"status":"running"}',
    });
    expect(events.at(-1)).toMatchObject({ type: "status", state: "completed" });
  });

  it("serves only newer events after a cursor", async () => {
    const r = rt();
    const { ref } = await r.submit("Check", ctx, "k");
    const first = await r.events(ref);
    const later = await r.events(ref, first.cursor);
    expect(later.events.every((e) => e.seq > first.cursor)).toBe(true);
    await drive(r, ref);
    const rest = await r.events(ref, first.cursor);
    expect(rest.events.length).toBeGreaterThan(0);
    expect((await r.events(ref, rest.cursor)).events).toEqual([]);
  });

  it("turns a plan_change tool result into plan.proposed", async () => {
    const r = rt();
    const { ref } = await r.submit("Check", ctx, "k");
    // Drive the fixture's script by hand: a plan tool result in the second step.
    const session = h.fixture.sessions.get(ref);
    for (const ws of session?.subscribers ?? []) {
      const send = (payload: Record<string, unknown>) =>
        ws.send(JSON.stringify({ type: "event", event: "agent", payload }));
      send({
        sessionKey: ref,
        stream: "tool",
        data: {
          phase: "start",
          name: "infra_plan_change",
          toolCallId: "p1",
          args: '{"action":"snapshot"}',
        },
      });
      send({
        sessionKey: ref,
        stream: "tool",
        data: {
          phase: "result",
          name: "infra_plan_change",
          toolCallId: "p1",
          result: { id: "urn:infra-plane:plan:abc123" },
        },
      });
    }
    const { events } = await r.events(ref);
    expect(events.find((e) => e.type === "plan.proposed")).toMatchObject({
      planId: "urn:infra-plane:plan:abc123",
    });
    expect(events.find((e) => e.type === "tool.started")).toMatchObject({
      arguments: { action: "snapshot" },
    });
  });
});

describe("cancel and resume", () => {
  it("cancel aborts an active run; a finished run is left as it is", async () => {
    const r = rt();
    const a = await r.submit("Check", ctx, "a");
    expect((await r.cancel(a.ref)).state).toBe("canceled");
    const { events } = await r.events(a.ref);
    expect(events.at(-1)).toMatchObject({ type: "status", state: "canceled" });
    const b = await r.submit("Check", ctx, "b");
    await drive(r, b.ref);
    expect((await r.cancel(b.ref)).state).toBe("completed");
  });

  it("resume sends a follow-up turn once the turn is over, and Conflict before", async () => {
    const r = rt();
    const { ref } = await r.submit("Check", ctx, "k");
    const err = await r.resume(ref, "go on").catch((e: unknown) => e);
    expect((err as PortError).code).toBe("Conflict");
    await drive(r, ref);
    const resumed = await r.resume(ref, "Now compare with last week.");
    expect(resumed.state).toBe("working");
    expect(h.fixture.sessions.get(ref)?.runs).toHaveLength(2);
    expect(
      h.fixture.sessions
        .get(ref)
        ?.messages.some((m) => m.content === "Now compare with last week."),
    ).toBe(true);
    expect((await drive(r, ref)).state).toBe("completed");
  });
});

describe("connection", () => {
  it("probe reads health", async () => {
    await rt().probe();
    expect(h.fixture.requests).toEqual(["connect", "health"]);
  });

  it("a wrong token is Forbidden and never appears in the message", async () => {
    const err = await rt({ token: "wrong-token-value" })
      .probe()
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PortError);
    expect((err as PortError).code).toBe("Forbidden");
    expect((err as PortError).message).not.toContain("wrong-token-value");
  });

  it("an unreachable gateway is Unreachable", async () => {
    const err = await rt({ url: "ws://127.0.0.1:1" })
      .probe()
      .catch((e: unknown) => e);
    expect((err as PortError).code).toBe("Unreachable");
    expect((err as PortError).message).not.toContain("127.0.0.1");
  });

  it("reconnects once after a dropped socket and carries on", async () => {
    const r = rt();
    const { ref } = await r.submit("Check", ctx, "k");
    await r.get(ref);
    h.fixture.dropConnections();
    await new Promise((resolve) => setTimeout(resolve, 50));
    const s = await drive(r, ref);
    expect(s.state).toBe("completed");
    expect(h.fixture.requests.filter((m) => m === "connect")).toHaveLength(2);
  });

  it("when the gateway is gone, get keeps the last state and events reports one error", async () => {
    const r = rt({ connectTimeoutMs: 300, requestTimeoutMs: 300 });
    const { ref } = await r.submit("Check", ctx, "k");
    await h.close();
    const s = await r.get(ref);
    expect(s.state).toBe("submitted");
    const { events } = await r.events(ref);
    expect(events.filter((e) => e.type === "error")).toHaveLength(1);
    await r.events(ref);
    expect((await r.events(ref)).events.filter((e) => e.type === "error")).toHaveLength(1);
  });

  it("a ref from before a restart is rebuilt from the gateway; an unknown one is NotFound", async () => {
    const a = await rt().submit("Check", ctx, "k");
    const fresh = rt();
    const s = await fresh.get(a.ref);
    expect(s.state).toBe("working");
    const err = await fresh.get("infra-plane-unknown").catch((e: unknown) => e);
    expect((err as PortError).code).toBe("NotFound");
  });
});
