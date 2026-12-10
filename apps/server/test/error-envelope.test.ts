// FR-004 / SC-002: every JSON error body the HTTP server sends is a contract envelope whose
// status is the registry's status for its code. One table drives each failing path.

import { type ErrorCode, errorEnvelopeSchema, statusOf } from "@infra-plane/contracts";
import { PortError, type PortErrorCode } from "@infra-plane/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

let h: Harness;
let web: Harness;
let cookie: string;
let csrf: string;

const signInOperator = async (on: Harness) => {
  const r = await signIn(on, "operator@example.internal");
  if (!r.cookie) throw new Error("no session cookie");
  const ctx = await on.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${r.cookie}` },
  });
  return { cookie: r.cookie, csrf: ((await ctx.json()) as { csrfToken: string }).csrfToken };
};

beforeAll(async () => {
  h = await startHarness();
  web = await startHarness({ web: { loadHandler: async () => async () => new Response("ok") } });
  h.app.get("/__test/boom", () => {
    throw new Error("leaky detail example.internal /srv/secret");
  });
  h.app.get("/__test/port/:code", (c) => {
    throw new PortError(c.req.param("code") as PortErrorCode, "adapter detail example.internal");
  });
  ({ cookie, csrf } = await signInOperator(h));
});
afterAll(async () => {
  await h.close();
  await web.close();
});

const operator = (method: string, path: string, body?: unknown) =>
  h.app.request(path, {
    method,
    headers: {
      cookie: `ip_session=${cookie}`,
      origin: ORIGIN,
      "x-csrf-token": csrf,
      "content-type": "application/json",
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

const expectEnvelope = async (res: Response, code: ErrorCode) => {
  expect(res.status).toBe(statusOf(code));
  const parsed = errorEnvelopeSchema.safeParse(await res.json());
  expect(parsed.success).toBe(true);
  if (parsed.success) {
    expect(parsed.data.error.code).toBe(code);
    expect(parsed.data.error.message).not.toMatch(/example\.internal|\/srv\/|secret/);
  }
};

const planBody = { action: "vm.start", vmid: 9004 };

describe("every failing path answers one envelope", () => {
  const paths: [string, () => Response | Promise<Response>, ErrorCode][] = [
    ["no session", () => h.app.request("/api/agent-keys"), "unauthenticated"],
    [
      "agent key on /api",
      () => h.app.request("/api/agent-keys", { headers: { authorization: "Bearer ipk_x" } }),
      "unauthenticated",
    ],
    [
      "csrf",
      () =>
        h.app.request("/api/agent-keys", {
          method: "POST",
          headers: { cookie: `ip_session=${cookie}`, origin: ORIGIN },
        }),
      "csrf-failed",
    ],
    ["unknown api path", () => operator("GET", "/api/nothing-here"), "not-found"],
    ["reserved path on the web handler", () => web.app.request("/healthz/extra"), "not-found"],
    ["agent key body", () => operator("POST", "/api/agent-keys", { name: 5 }), "bad-input"],
    ["revoke unknown key", () => operator("POST", "/api/agent-keys/nope/revoke"), "not-found"],
    [
      "plan with an unknown action",
      () => operator("POST", "/api/plans", { action: "vm.nope", vmid: 9004 }),
      "bad-input",
    ],
    ["unknown plan", () => operator("GET", "/api/plans/urn:infra-plane:plan:nope"), "not-found"],
    ["unknown vm snapshots", () => operator("GET", "/api/vms/987654/snapshots"), "not-found"],
    ["bad vmid", () => operator("GET", "/api/vms/abc/snapshots"), "bad-input"],
    ["bad audit cursor", () => operator("GET", "/api/audit?cursor=%00%00"), "bad-input"],
    ["q&a without a question", () => operator("POST", "/api/qa/turns", {}), "bad-input"],
    [
      "unknown conversation",
      () => operator("GET", "/api/qa/conversations/urn:infra-plane:conversation:nope"),
      "not-found",
    ],
    ["unexpected exception", () => h.app.request("/__test/boom"), "internal"],
  ];

  it.each(paths)("%s", async (_name, call, code) => {
    await expectEnvelope(await call(), code);
  });

  it("an unknown plan cannot be approved or applied", async () => {
    for (const verb of ["approve", "reject", "apply"]) {
      await expectEnvelope(
        await operator("POST", `/api/plans/urn:infra-plane:plan:nope/${verb}`, { planVersion: 1 }),
        "not-found",
      );
    }
  });

  it("a gate refusal keeps its registry code and status (apply before approval)", async () => {
    const made = await operator("POST", "/api/plans", planBody);
    expect(made.status).toBe(201);
    const plan = (await made.json()) as { id: string };
    await expectEnvelope(await operator("POST", `/api/plans/${plan.id}/apply`, {}), "not-approved");
  });

  it("answers 503 store-unavailable while the store is down", async () => {
    h.setStoreUp(false);
    h.advance(2500);
    try {
      await expectEnvelope(await h.app.request("/api/agent-keys"), "store-unavailable");
    } finally {
      h.setStoreUp(true);
      h.advance(2500);
    }
  });
});

describe("a PortError that escapes an operation maps to one registry code", () => {
  const cases: [PortErrorCode, ErrorCode][] = [
    ["Unreachable", "unreachable"],
    ["NotFound", "not-found"],
    ["Forbidden", "forbidden"],
    ["Invalid", "bad-input"],
    ["Conflict", "stale-version"],
    ["Exists", "stale-version"],
    ["VersionConflict", "stale-version"],
    ["Unsupported", "unsupported"],
  ];
  it.each(cases)("%s -> %s", async (port, code) => {
    await expectEnvelope(await h.app.request(`/__test/port/${port}`), code);
  });
});

describe("MCP tool errors carry the registry code", () => {
  let secret = "";
  let rpcId = 0;
  const call = async (name: string, args: unknown) => {
    const res = await h.app.request("/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        authorization: `Bearer ${secret}`,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: ++rpcId,
        method: "tools/call",
        params: { name, arguments: args },
      }),
    });
    const out = (await res.json()) as {
      result: { isError?: boolean; structuredContent?: unknown; content: { text: string }[] };
    };
    return out.result;
  };

  beforeAll(async () => {
    const res = await operator("POST", "/api/agent-keys", { name: "envelope-test" });
    secret = ((await res.json()) as { secret: string }).secret;
  });

  it.each([
    ["get_vm", { vmid: 987654 }, "not-found"],
    ["apply_change", { planId: "urn:infra-plane:plan:nope" }, "not-found"],
    ["get_answer", { answerId: "urn:infra-plane:answer:nope" }, "not-found"],
  ] as const)("%s refused -> %s", async (tool, args, code) => {
    const r = await call(tool, args);
    expect(r.isError).toBe(true);
    const parsed = errorEnvelopeSchema.parse(r.structuredContent);
    expect(parsed.error.code).toBe(code);
  });
});
