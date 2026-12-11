// FR-012 / US3: every route that takes a body, a path parameter or a query parses it with a
// contract schema before any operation runs, and answers 400 `bad-input` with the zod issue
// paths and messages in `details` (never the input values). Valid requests the routes accepted
// before still pass.

import { errorEnvelopeSchema } from "@infra-plane/contracts";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

let h: Harness;
let cookie: string;
let csrf: string;

beforeAll(async () => {
  h = await startHarness();
  const r = await signIn(h, "operator@example.internal");
  if (!r.cookie) throw new Error("no session cookie");
  cookie = r.cookie;
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${cookie}` },
  });
  csrf = ((await ctx.json()) as { csrfToken: string }).csrfToken;
});
afterAll(async () => {
  await h.close();
});

const call = (method: string, path: string, body?: string) =>
  h.app.request(path, {
    method,
    headers: {
      cookie: `ip_session=${cookie}`,
      origin: ORIGIN,
      "x-csrf-token": csrf,
      "content-type": "application/json",
    },
    ...(body !== undefined ? { body } : {}),
  });

const SECRET_VALUE = "leaky-value-example.internal";

/** 400 bad-input, issues with paths and messages, and none of the input values. */
const expectBadInput = async (res: Response, path?: string) => {
  expect(res.status).toBe(400);
  const text = await res.text();
  const env = errorEnvelopeSchema.parse(JSON.parse(text));
  expect(env.error.code).toBe("bad-input");
  const details = env.error.details as { issues: { path: unknown[]; message: string }[] };
  expect(details.issues.length).toBeGreaterThan(0);
  for (const i of details.issues) {
    expect(Array.isArray(i.path)).toBe(true);
    expect(typeof i.message).toBe("string");
  }
  if (path !== undefined) expect(details.issues.map((i) => i.path.join("."))).toContain(path);
  expect(text).not.toContain(SECRET_VALUE);
};

describe("malformed input answers 400 bad-input before an operation runs", () => {
  it("POST /api/plans: wrong types and a missing field", async () => {
    const spy = vi.spyOn(h.gate, "planChange");
    try {
      await expectBadInput(
        await call("POST", "/api/plans", JSON.stringify({ action: SECRET_VALUE, vmid: "9004" })),
        "action",
      );
      await expectBadInput(
        await call("POST", "/api/plans", JSON.stringify({ action: "vm.start" })),
        "vmid",
      );
      await expectBadInput(await call("POST", "/api/plans", "not json"));
      await expectBadInput(await call("POST", "/api/plans", JSON.stringify([1])));
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  it("POST /api/backups/subjects/:key/proofs: body fields and the key", async () => {
    const spy = vi.spyOn(h.backups, "recordProof");
    try {
      const url = "/api/backups/subjects/vm%3A9001/proofs";
      await expectBadInput(await call("POST", url, JSON.stringify({})), "backupSourceName");
      await expectBadInput(
        await call(
          "POST",
          url,
          JSON.stringify({
            backupSourceName: "hypervisor",
            backupId: "x",
            performedAt: "2026-12-01T00:00:00Z",
            restoredTo: "r",
            checks: "c",
            outcome: SECRET_VALUE,
            evidence: "",
          }),
        ),
        "outcome",
      );
      await expectBadInput(await call("POST", url, "not json"));
      await expectBadInput(
        await call("POST", "/api/backups/subjects/not-a-key/proofs", JSON.stringify({})),
        "key",
      );
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  it("GET /api/backups/subjects/:key: a malformed key", async () => {
    await expectBadInput(await call("GET", "/api/backups/subjects/vm%3A0"), "key");
    await expectBadInput(await call("GET", "/api/backups/subjects/service"), "key");
  });

  it("POST /api/plans: vm.backup with a non-text storage is refused before any plan exists", async () => {
    const res = await call(
      "POST",
      "/api/plans",
      JSON.stringify({ action: "vm.backup", vmid: 9001, params: { storage: 5 } }),
    );
    expect(res.status).toBe(400);
    expect(errorEnvelopeSchema.parse(await res.json()).error.code).toBe("bad-input");
  });

  it("POST /api/plans/:id/approve and /reject: planVersion", async () => {
    const spy = vi.spyOn(h.gate, "approve");
    const spyReject = vi.spyOn(h.gate, "reject");
    try {
      for (const verb of ["approve", "reject"]) {
        await expectBadInput(
          await call("POST", `/api/plans/urn:infra-plane:plan:x/${verb}`, "{}"),
          "planVersion",
        );
        await expectBadInput(
          await call(
            "POST",
            `/api/plans/urn:infra-plane:plan:x/${verb}`,
            JSON.stringify({ planVersion: SECRET_VALUE }),
          ),
          "planVersion",
        );
      }
      expect(spy).not.toHaveBeenCalled();
      expect(spyReject).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
      spyReject.mockRestore();
    }
  });

  it("POST /api/plans/:id/apply: waitSec", async () => {
    const spy = vi.spyOn(h.gate, "applyChange");
    try {
      await expectBadInput(
        await call(
          "POST",
          "/api/plans/urn:infra-plane:plan:x/apply",
          JSON.stringify({ waitSec: SECRET_VALUE }),
        ),
        "waitSec",
      );
      await expectBadInput(await call("POST", "/api/plans/urn:infra-plane:plan:x/apply", "{"));
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  it("POST /api/agent-keys: name", async () => {
    await expectBadInput(
      await call("POST", "/api/agent-keys", JSON.stringify({ name: 5 })),
      "name",
    );
    await expectBadInput(await call("POST", "/api/agent-keys", JSON.stringify({})), "name");
    await expectBadInput(
      await call("POST", "/api/agent-keys", JSON.stringify({ name: "x".repeat(101) })),
      "name",
    );
    const list = (await (await call("GET", "/api/agent-keys")).json()) as { keys: unknown[] };
    expect(list.keys).toEqual([]);
  });

  it("POST /api/qa/turns: question and conversationId", async () => {
    await expectBadInput(await call("POST", "/api/qa/turns", JSON.stringify({})), "question");
    await expectBadInput(
      await call("POST", "/api/qa/turns", JSON.stringify({ question: "q", conversationId: 7 })),
      "conversationId",
    );
    await expectBadInput(await call("POST", "/api/qa/turns", "nope"));
  });

  it("GET /api/vms/:vmid/snapshots: a path parameter that is not a positive integer", async () => {
    await expectBadInput(await call("GET", "/api/vms/abc/snapshots"), "vmid");
    await expectBadInput(await call("GET", "/api/vms/0/snapshots"), "vmid");
  });

  it("refused input is audited like any other refusal", async () => {
    const before = (await h.audits()).length;
    await call("POST", "/api/plans", JSON.stringify({ action: "vm.start" }));
    const after = await h.audits();
    expect(after.length).toBe(before + 1);
    expect(after.at(-1)?.outcome).toBe("refused");
  });
});

describe("requests the routes accepted before still pass", () => {
  it("a plan with extra fields and null params", async () => {
    const res = await call(
      "POST",
      "/api/plans",
      JSON.stringify({ action: "vm.start", vmid: 9004, params: null, extra: true }),
    );
    expect(res.status).toBe(201);
  });

  it("apply with no body is parsed, then the gate answers its own code", async () => {
    const made = await call(
      "POST",
      "/api/plans",
      JSON.stringify({ action: "vm.start", vmid: 9004 }),
    );
    const plan = (await made.json()) as { id: string };
    const res = await call("POST", `/api/plans/${plan.id}/apply`);
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("not-approved");
  });

  it("list plans ignores an unknown status and a non-integer vmid", async () => {
    expect((await call("GET", "/api/plans?status=nope&vmid=abc&extra=1")).status).toBe(200);
    expect((await call("GET", "/api/plans?vmid=9004")).status).toBe(200);
  });

  it("audit filters arrive as strings and are checked by the audit service", async () => {
    expect((await call("GET", "/api/audit?vmid=9004&outcome=refused&extra=1")).status).toBe(200);
    const bad = await call("GET", "/api/audit?outcome=nope");
    expect(bad.status).toBe(400);
  });

  it("a numeric path vmid still resolves", async () => {
    expect((await call("GET", "/api/vms/9004/snapshots")).status).toBe(200);
  });

  it("list conversations takes an optional cursor", async () => {
    expect((await call("GET", "/api/qa/conversations")).status).toBe(200);
  });
});
