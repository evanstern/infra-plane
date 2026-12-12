import { isAgentRunFinal, PortError } from "@infra-plane/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createPaperclipAgentRuntime, mapStatus, paperclipIssueUrl } from "../src/index.js";
import { type Harness, startFixture } from "./helpers.js";

let h: Harness;
beforeEach(async () => {
  h = await startFixture();
});
afterEach(async () => {
  await h.close();
});

const rt = (over: Record<string, unknown> = {}) =>
  createPaperclipAgentRuntime({ ...h.options, ...over });
const ctx = { contextIds: ["vm:101"] };

const codeOf = async (p: Promise<unknown>): Promise<string> => {
  const e = await p.then(
    () => null,
    (x: unknown) => x,
  );
  expect(e).toBeInstanceOf(PortError);
  return (e as PortError).code;
};

describe("status mapping (spec 079 D2)", () => {
  it.each([
    ["backlog", "submitted"],
    ["todo", "submitted"],
    ["in_progress", "working"],
    ["in_review", "input-required"],
    ["blocked", "input-required"],
    ["done", "completed"],
    ["cancelled", "canceled"],
    ["something_new", "working"],
  ])("%s reads %s", (raw, state) => {
    expect(mapStatus(raw)).toBe(state);
  });
  it("reads working for no status at all", () => {
    expect(mapStatus(null)).toBe("working");
  });
});

describe("submit", () => {
  it("creates one issue for the agent, with the task, the context block and the key label", async () => {
    const s = await rt().submit("Check vm-example-01\nLook at backups.", ctx, "key-1");
    expect(s.state).toBe("submitted");
    const issue = h.fixture.issues.get(s.ref);
    expect(issue).toMatchObject({
      title: "Check vm-example-01",
      assigneeAgentId: "agent-example",
      projectId: "project-example",
      status: "todo",
    });
    expect(issue?.description).toContain("Look at backups.");
    expect(issue?.description).toContain('```infra-plane-context\n{"contextIds":["vm:101"]}\n```');
    expect(Object.keys(issue?.kvLabels ?? {})).toEqual(["infraplane.key"]);
    // The raw key is not stored; only its digest.
    expect(JSON.stringify(issue)).not.toContain("key-1");
  });

  it("omits the project when none is set", async () => {
    const s = await createPaperclipAgentRuntime({ ...h.options, project: undefined }).submit(
      "t",
      { contextIds: [] },
      "k",
    );
    expect(h.fixture.issues.get(s.ref)?.projectId).toBeNull();
    expect(h.fixture.issues.get(s.ref)?.description).toBe("t");
  });

  it("replays the same issue for the same key and makes no second one", async () => {
    const a = await rt().submit("t", ctx, "same");
    const b = await rt().submit("t", ctx, "same");
    expect(b.ref).toBe(a.ref);
    expect(h.fixture.issues.size).toBe(1);
  });

  it("sends the key as a bearer token and maps a refusal to Forbidden without echoing it", async () => {
    const bad = rt({ apiKey: "wrong-key-value" });
    const err = await bad.submit("t", ctx, "k").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PortError);
    expect((err as PortError).code).toBe("Forbidden");
    expect((err as PortError).message).not.toContain("wrong-key-value");
  });
});

describe("get and events", () => {
  it("reads the agent's last comment as the result once the issue is done", async () => {
    const r = rt();
    const { ref } = await r.submit("Check", ctx, "k");
    let s = await r.get(ref);
    for (let i = 0; i < 10 && !isAgentRunFinal(s.state); i++) s = await r.get(ref);
    expect(s).toMatchObject({
      state: "completed",
      result: "Checked vm:101: nothing needs a change.",
    });
  });

  it("builds message and status events in time order with stable seq across polls", async () => {
    const r = rt();
    const { ref } = await r.submit("Check", ctx, "k");
    let first = await r.events(ref);
    let cursor = first.cursor;
    const seen = [...first.events];
    for (let i = 0; i < 6; i++) {
      const next = await r.events(ref, cursor);
      expect(next.events.every((e) => e.seq > cursor)).toBe(true);
      seen.push(...next.events);
      cursor = next.cursor;
    }
    first = await r.events(ref);
    // What arrived piecewise is what a full read holds.
    expect(seen.map((e) => e.seq)).toEqual(first.events.map((e) => e.seq));
    const types = first.events.map((e) =>
      e.type === "status" ? `status:${e.state}` : e.type === "message" ? "message" : e.type,
    );
    expect(types).toEqual([
      "status:submitted",
      "status:working",
      "message",
      "message",
      "message",
      "status:completed",
    ]);
    const msgs = first.events.flatMap((e) => (e.type === "message" ? [e.text] : []));
    expect(msgs[0]).toContain("Reading the state of vm:101");
  });

  it("shows an unknown status as working with the raw status as a message", async () => {
    const r = rt();
    const { ref } = await r.submit("Check", ctx, "k");
    const issue = h.fixture.issues.get(ref);
    if (issue) issue.status = "in_triage";
    expect((await r.get(ref)).state).toBe("working");
    const { events } = await r.events(ref);
    expect(
      events.some((e) => e.type === "message" && e.text === "Paperclip status: in_triage"),
    ).toBe(true);
  });

  it("reads a plan the agent names in a comment as plan.proposed", async () => {
    const r = rt();
    const { ref } = await r.submit("Check", ctx, "k");
    h.fixture.comments.push({
      id: "c-plan",
      issueId: ref,
      body: "I proposed urn:infra-plane:plan:abc123 for review.",
      createdAt: new Date(Date.UTC(2026, 11, 12, 10, 0, 0)).toISOString(),
      authorAgentId: "agent-example",
      authorUserId: null,
    });
    const { events } = await r.events(ref);
    const i = events.findIndex((e) => e.type === "plan.proposed");
    expect(events[i]).toMatchObject({ planId: "urn:infra-plane:plan:abc123" });
    expect(events[i - 1]).toMatchObject({ type: "message" });
  });

  it("is NotFound for a missing issue", async () => {
    expect(await codeOf(rt().get("nope"))).toBe("NotFound");
    expect(await codeOf(rt().events("nope"))).toBe("NotFound");
  });

  it("does not show a person's own comment as the agent's message", async () => {
    const r = rt();
    const { ref } = await r.submit("Check [blocked]", ctx, "k");
    for (let i = 0; i < 5; i++) await r.get(ref);
    await r.resume(ref, "Use the newest snapshot.");
    const { events } = await r.events(ref);
    expect(events.some((e) => e.type === "message" && e.text === "Use the newest snapshot.")).toBe(
      false,
    );
  });
});

describe("blocked, resume and cancel (spec 079 story 1.3)", () => {
  it("a blocked issue is input-required with the question as its result; resume continues it", async () => {
    const r = rt();
    const { ref } = await r.submit("Check [blocked]", ctx, "k");
    let s = await r.get(ref);
    for (let i = 0; i < 6 && s.state !== "input-required"; i++) s = await r.get(ref);
    expect(s.state).toBe("input-required");
    expect(s.result).toContain("Which snapshot");

    const resumed = await r.resume(ref, "Use the newest snapshot.");
    expect(resumed.state).not.toBe("input-required");
    const comment = h.fixture.comments.find((c) => c.body === "Use the newest snapshot.");
    expect(comment?.issueId).toBe(ref);
    for (let i = 0; i < 6 && !isAgentRunFinal(s.state); i++) s = await r.get(ref);
    expect(s.state).toBe("completed");
  });

  it("refuses to resume a run that is not waiting", async () => {
    const r = rt();
    const { ref } = await r.submit("Check", ctx, "k");
    expect(await codeOf(r.resume(ref, "go on"))).toBe("Conflict");
  });

  it("cancel sets the issue cancelled and leaves a finished one alone", async () => {
    const r = rt();
    const a = await r.submit("Check", ctx, "a");
    expect((await r.cancel(a.ref)).state).toBe("canceled");
    expect(h.fixture.issues.get(a.ref)?.status).toBe("cancelled");
    const { events } = await r.events(a.ref);
    expect(events.at(-1)).toMatchObject({ type: "status", state: "canceled" });

    const b = await r.submit("Check", ctx, "b");
    let s = await r.get(b.ref);
    for (let i = 0; i < 6 && !isAgentRunFinal(s.state); i++) s = await r.get(b.ref);
    expect((await r.cancel(b.ref)).state).toBe("completed");
  });
});

describe("probe, errors and the issue URL", () => {
  it("probe reads the company; an unknown company is NotFound", async () => {
    await expect(rt().probe()).resolves.toBeUndefined();
    expect(await codeOf(rt({ company: "other" }).probe())).toBe("NotFound");
  });

  it("an unreachable server is Unreachable and names no URL or key", async () => {
    const r = createPaperclipAgentRuntime({
      ...h.options,
      fetch: (async () => {
        throw new Error("connect ECONNREFUSED paperclip.example.internal");
      }) as unknown as typeof fetch,
    });
    const err = await r.probe().catch((e: unknown) => e);
    expect((err as PortError).code).toBe("Unreachable");
    expect((err as PortError).message).not.toContain("example.internal");
    expect((err as PortError).message).not.toContain(h.options.apiKey);
  });

  it("builds the issue URL as text from the base URL", () => {
    expect(paperclipIssueUrl("https://paperclip.example.internal/", "issue 1")).toBe(
      "https://paperclip.example.internal/issues/issue%201",
    );
  });
});
