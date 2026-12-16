// TASK-90 T001 to T003: pins the MCP surface before the tools move into the core registry
// (spec 037). A golden tools/list, one valid call per tool (structured content key set, audit
// trail with tool, target and planId), and the error paths of the audited wrapper.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { errorEnvelopeSchema } from "@infra-plane/contracts";
import { type AuditEntry, PortError } from "@infra-plane/core";
import { createFakeHypervisor } from "@infra-plane/hypervisor-fake";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";
import { qaFixture, settledAnswer } from "./qa-support.js";

const GOLDEN = join(dirname(fileURLToPath(import.meta.url)), "fixtures/mcp-tools-list.golden.json");

let h: Harness;
let secret: string;
let keyId: string;
let opCookie: string;
let opCsrf: string;
let rpcId = 0;

const operatorApi = (path: string, body: unknown) =>
  h.app.request(path, {
    method: "POST",
    headers: {
      cookie: `ip_session=${opCookie}`,
      origin: ORIGIN,
      "x-csrf-token": opCsrf,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });

const rpc = async (auth: string, method: string, params: unknown) => {
  const res = await h.app.request("/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      authorization: `Bearer ${auth}`,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }),
  });
  return (await res.json()) as { result?: Record<string, unknown> };
};

interface ToolOut {
  readonly isError: boolean;
  readonly data: Record<string, unknown>;
  readonly text: string;
  readonly structured: unknown;
}
const callOn = async (harness: Harness, auth: string, name: string, args: unknown) => {
  const prev = h;
  h = harness;
  try {
    const out = await rpc(auth, "tools/call", { name, arguments: args });
    const r = out.result as
      | { isError?: boolean; structuredContent?: unknown; content?: { text?: string }[] }
      | undefined;
    return {
      isError: r?.isError === true,
      data: (r?.structuredContent ?? {}) as Record<string, unknown>,
      text: r?.content?.[0]?.text ?? "",
      structured: r?.structuredContent,
    } satisfies ToolOut;
  } finally {
    h = prev;
  }
};
const call = (name: string, args: unknown) => callOn(h, secret, name, args);

const fixture = qaFixture();

beforeAll(async () => {
  h = await startHarness({ qa: fixture.qa });
  const r = await signIn(h, "operator@example.internal");
  opCookie = r.cookie ?? "";
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${opCookie}` },
  });
  opCsrf = ((await ctx.json()) as { csrfToken: string }).csrfToken;
  const minted = (await (await operatorApi("/api/agent-keys", { name: "tools-test" })).json()) as {
    key: { id: string };
    secret: string;
  };
  secret = minted.secret;
  keyId = minted.key.id;
});
afterAll(async () => {
  await h.close();
});

describe("tools/list golden (T001)", () => {
  it("matches the pinned names, titles, descriptions, schemas and annotations", async () => {
    const out = await rpc(secret, "tools/list", {});
    const tools = (out.result as { tools: unknown[] }).tools;
    expect(tools).toHaveLength(43);
    const text = `${JSON.stringify(tools, null, 2)}\n`;
    if (process.env.UPDATE_GOLDEN === "1") writeFileSync(GOLDEN, text);
    expect(JSON.parse(text)).toEqual(JSON.parse(readFileSync(GOLDEN, "utf8")));
  });
});

/** The audit entries a call wrote: everything after the entries seen before it. */
const auditedBy = async (run: () => Promise<unknown>, tool: string): Promise<AuditEntry[]> => {
  const before = (await h.audits()).length;
  await run();
  return (await h.audits()).slice(before).filter((e) => e.tool === tool);
};

const PLAN_KEYS = [
  "action",
  "approvalId",
  "blastRadius",
  "brief",
  "createdAt",
  "destructive",
  "expectedResult",
  "expiresAt",
  "fingerprint",
  "id",
  "outcome",
  "outcomeMessage",
  "params",
  "requestedBy",
  "status",
  "steps",
  "target",
  "updatedAt",
  "version",
  "vmid",
];
const keysOf = (data: Record<string, unknown>) => Object.keys(data).sort();

describe("one valid call per tool (T002)", () => {
  let planId = "";
  let answerId = "";
  let conversationId = "";

  const expectTrail = (
    entries: AuditEntry[],
    tool: string,
    over: { target?: unknown; planId?: string | null } = {},
  ) => {
    expect(entries.map((e) => e.outcome)).toEqual(["allowed", "succeeded"]);
    for (const e of entries) {
      expect(e).toMatchObject({
        surface: "mcp",
        tool,
        actor: { kind: "agent", keyId },
        target: over.target ?? null,
        planId: over.planId ?? null,
      });
    }
  };

  const tools: {
    tool: string;
    args: () => unknown;
    keys: string[];
    target?: () => unknown;
    planId?: () => string | null;
    check?: (data: Record<string, unknown>) => void;
  }[] = [
    {
      tool: "whoami",
      args: () => ({}),
      keys: ["keyId", "name"],
      check: (d) => expect(d).toEqual({ keyId, name: "tools-test" }),
    },
    { tool: "list_nodes", args: () => ({}), keys: ["confirmedAt", "nodes", "stale"] },
    {
      tool: "list_vms",
      args: () => ({ node: "pve1" }),
      keys: ["confirmedAt", "stale", "vms"],
      target: () => ({ node: "pve1" }),
    },
    {
      tool: "get_vm",
      args: () => ({ vmid: 9001 }),
      keys: ["vm"],
      target: () => ({ vmid: 9001 }),
      check: (d) => expect(d.vm).toMatchObject({ vmid: 9001 }),
    },
    {
      tool: "list_snapshots",
      args: () => ({ vmid: 9001 }),
      keys: ["snapshots", "vm"],
      target: () => ({ vmid: 9001 }),
    },
    { tool: "list_backups", args: () => ({}), keys: ["readAt", "sources", "subjects"] },
    {
      tool: "get_backup_subject",
      args: () => ({ key: "vm:9002" }),
      keys: ["proofs", "recent", "state", "subject"],
      target: () => ({ key: "vm:9002" }),
    },
    { tool: "query_audit", args: () => ({}), keys: ["entries", "nextCursor"] },
    {
      tool: "verify_audit",
      args: () => ({}),
      keys: ["intact"],
      check: (d) => expect(d.intact).toBe(true),
    },
    {
      tool: "plan_change",
      args: () => ({ action: "vm.reboot", vmid: 9002 }),
      keys: PLAN_KEYS,
      target: () => ({ vmid: 9002 }),
      // The created plan links its own entry.
      planId: () => planId,
    },
    {
      tool: "get_plan",
      args: () => ({ planId }),
      keys: PLAN_KEYS,
      planId: () => planId,
    },
    {
      tool: "apply_change",
      args: () => ({ planId, waitSec: 10 }),
      keys: PLAN_KEYS,
      planId: () => planId,
      check: (d) => expect(d.status).toBe("applied"),
    },
    {
      tool: "get_task_log",
      args: () => ({ planId }),
      keys: ["content", "source", "untrusted"],
      planId: () => planId,
    },
    { tool: "list_plans", args: () => ({ vmid: 9002 }), keys: ["nextCursor", "plans"] },
    {
      tool: "ask_question",
      args: () => ({ question: "how long do restores take?" }),
      keys: [
        "abstain",
        "answer",
        "answerId",
        "citations",
        "conversationId",
        "cutOff",
        "error",
        "sentences",
        "sources",
        "state",
        "turn",
      ],
      target: () => ({ answerId, conversationId }),
    },
    {
      tool: "get_answer",
      args: () => ({ answerId }),
      keys: [
        "abstain",
        "actor",
        "answerId",
        "asked",
        "conversationId",
        "cutOff",
        "finishedAt",
        "level3",
        "question",
        "retracted",
        "sentences",
        "sources",
        "state",
        "turn",
      ],
      target: () => ({ answerId }),
    },
    {
      tool: "get_answer_freshness",
      args: () => ({ answerId }),
      keys: ["items"],
      target: () => ({ answerId }),
    },
    { tool: "list_conversations", args: () => ({}), keys: ["items", "nextCursor"] },
    {
      tool: "get_conversation",
      args: () => ({ conversationId }),
      keys: [
        "actor",
        "conversationId",
        "firstQuestion",
        "lastTurnAt",
        "running",
        "started",
        "turnCount",
        "turns",
      ],
      target: () => ({ conversationId }),
    },
  ];

  it.each(tools.map((t) => [t.tool, t] as const))("%s", async (name, t) => {
    // plan_change leads into the operator approval that apply_change needs.
    if (name === "apply_change") {
      const p = await operatorApi(`/api/plans/${encodeURIComponent(planId)}/approve`, {
        planVersion: (await (async () => {
          const got = await call("get_plan", { planId });
          return got.data.version;
        })()) as number,
      });
      expect(p.status).toBe(200);
    }
    let out: ToolOut | undefined;
    const entries = await auditedBy(async () => {
      out = await call(name, t.args());
    }, name);
    if (!out) throw new Error("no result");
    expect(out.isError).toBe(false);
    expect(keysOf(out.data)).toEqual(t.keys);
    t.check?.(out.data);
    if (name === "plan_change") planId = out.data.id as string;
    if (name === "ask_question") {
      answerId = out.data.answerId as string;
      conversationId = out.data.conversationId as string;
      await settledAnswer(h, answerId);
      // The succeeded entry names the answer record (resultTarget); the intent entry has none.
      expect(entries.map((e) => e.outcome)).toEqual(["allowed", "succeeded"]);
      expect(entries[0]?.target).toBeNull();
      expect(entries[1]?.target).toEqual({ answerId, conversationId });
      return;
    }
    if (name === "plan_change") {
      // The intent entry carries no plan yet; the outcome entry links the created plan.
      expect(entries[0]?.planId).toBeNull();
      expect(entries[1]?.planId).toBe(planId);
      expect(entries[1]?.target).toEqual({ vmid: 9002 });
      expect(entries.map((e) => e.outcome)).toEqual(["allowed", "succeeded"]);
      return;
    }
    expectTrail(entries, name, {
      target: t.target?.() ?? null,
      planId: t.planId?.() ?? null,
    });
  });
});

describe("error paths (T003)", () => {
  const expectError = (out: ToolOut, code: string) => {
    expect(out.isError).toBe(true);
    expect(errorEnvelopeSchema.parse(out.structured).error.code).toBe(code);
    expect(JSON.stringify(out.structured)).not.toMatch(/example\.internal|boom/);
  };

  it("a refusal is audited allowed then refused, with the registry code and its reason", async () => {
    let out: ToolOut | undefined;
    const entries = await auditedBy(async () => {
      out = await call("get_vm", { vmid: 987654 });
    }, "get_vm");
    if (!out) throw new Error("no result");
    expectError(out, "not-found");
    expect(entries.map((e) => e.outcome)).toEqual(["allowed", "refused"]);
    expect(entries[1]?.reason).toBe("no such VM");
    expect(out.text).toBe("no such VM");
  });

  it("a gate refusal keeps the gate's code in the text and the envelope", async () => {
    const out = await call("apply_change", { planId: "urn:infra-plane:plan:nope" });
    expectError(out, "not-found");
    expect(out.text).toMatch(/^not-found: /);
  });

  it("bad input fails the schema before any audit entry", async () => {
    const before = (await h.audits()).length;
    const out = await call("get_vm", { vmid: "nope" });
    expect(out.isError).toBe(true);
    expect((await h.audits()).length).toBe(before);
  });

  describe("an adapter that throws", () => {
    let broken: Harness;
    let brokenSecret = "";
    let mode: "port" | "boom" = "port";
    beforeAll(async () => {
      const fake = createFakeHypervisor();
      broken = await startHarness({
        hypervisor: {
          ...fake,
          getVm: async (ref) => {
            if (mode === "port")
              throw new PortError("Unreachable", "adapter detail example.internal");
            await fake.getVm(ref);
            throw new Error("boom example.internal");
          },
        },
      });
      const r = await signIn(broken, "operator@example.internal");
      const ctx = await broken.app.request("/__test/web-context", {
        headers: { cookie: `ip_session=${r.cookie}` },
      });
      const csrf = ((await ctx.json()) as { csrfToken: string }).csrfToken;
      const res = await broken.app.request("/api/agent-keys", {
        method: "POST",
        headers: {
          cookie: `ip_session=${r.cookie}`,
          origin: ORIGIN,
          "x-csrf-token": csrf,
          "content-type": "application/json",
        },
        body: JSON.stringify({ name: "broken" }),
      });
      brokenSecret = ((await res.json()) as { secret: string }).secret;
    });
    afterAll(async () => {
      await broken.close();
    });

    it("a PortError maps to its registry code, audited as failed", async () => {
      mode = "port";
      const out = await callOn(broken, brokenSecret, "get_vm", { vmid: 9001 });
      expectError(out, "unreachable");
      expect(out.text).toMatch(/^get_vm failed: /);
      const entries = (await broken.audits()).filter((e) => e.tool === "get_vm");
      expect(entries.map((e) => e.outcome)).toEqual(["allowed", "failed"]);
    });

    it("an unexpected throw is internal, audited as failed", async () => {
      mode = "boom";
      const out = await callOn(broken, brokenSecret, "get_vm", { vmid: 9001 });
      expectError(out, "internal");
      const entries = (await broken.audits()).filter((e) => e.tool === "get_vm");
      expect(entries.map((e) => e.outcome).slice(-2)).toEqual(["allowed", "failed"]);
    });
  });

  it("a call with no key is refused at the transport and audited", async () => {
    const res = await h.app.request("/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "whoami", arguments: {} },
      }),
    });
    expect(res.status).toBe(401);
    expect((await h.audits()).at(-1)).toMatchObject({
      surface: "mcp",
      outcome: "refused",
      actor: { kind: "anonymous" },
    });
  });
});
