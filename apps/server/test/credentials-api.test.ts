// Spec 115: the broker through the whole stack with the demo's fake brokers. A VM apply walks
// plan, approve, apply over HTTP; the write receives a short-lived credential, the audit entries
// of the apply name its id, kind and expiry, Settings' view lists it, and no response, audit entry,
// record or log line holds its value (D8, SC6). With the defaults the page lists static adapters
// and nothing changes about an apply (SC1).
import { credentialsViewSchema } from "@infra-plane/contracts";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

interface Operator {
  readonly cookie: string;
  readonly csrf: string;
}
const operatorOf = async (h: Harness): Promise<Operator> => {
  const r = await signIn(h, "operator@example.internal");
  const cookie = r.cookie ?? "";
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${cookie}` },
  });
  return { cookie, csrf: ((await ctx.json()) as { csrfToken: string }).csrfToken };
};
const api = (h: Harness, op: Operator, method: string, path: string, body?: unknown) =>
  h.app.request(path, {
    method,
    headers: {
      cookie: `ip_session=${op.cookie}`,
      origin: ORIGIN,
      "x-csrf-token": op.csrf,
      "content-type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const enc = encodeURIComponent;

interface PlanBody {
  id: string;
  version: number;
  outcome: string | null;
}
const applyReboot = async (h: Harness, op: Operator, vmid: number) => {
  const p = (await (
    await api(h, op, "POST", "/api/plans", { action: "vm.reboot", vmid, params: {} })
  ).json()) as PlanBody;
  await api(h, op, "POST", `/api/plans/${enc(p.id)}/approve`, { planVersion: p.version });
  const done = await api(h, op, "POST", `/api/plans/${enc(p.id)}/apply`, {});
  return { id: p.id, status: done.status, body: (await done.json()) as PlanBody };
};

describe("with the demo's fake brokers", () => {
  let h: Harness;
  let op: Operator;
  const logs: string[] = [];
  beforeAll(async () => {
    h = await startHarness({ configEnv: { IP_BROKER_PROXMOX: "fake", IP_BROKER_GITHUB: "fake" } });
    op = await operatorOf(h);
  });
  afterAll(async () => {
    await h.close();
  });
  beforeEach(() => {
    for (const m of ["log", "info", "warn", "error", "debug"] as const) {
      vi.spyOn(console, m).mockImplementation((...a: unknown[]) => {
        logs.push(a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" "));
      });
    }
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("gives the write a credential, audits its id and lists it on the credentials page", async () => {
    const applied = await applyReboot(h, op, 9001);
    expect(applied.status).toBe(200);
    expect(applied.body.outcome).toBe("succeeded");

    const proxmox = h.credentials.fakes.proxmox;
    expect(proxmox).toBeDefined();
    const id = proxmox?.revoked().at(-1) ?? "";
    expect(id).toMatch(/^fake-proxmox-\d+$/);
    expect(proxmox?.live()).toEqual([]);
    expect(proxmox?.requests.at(-1)?.target).toEqual({ kind: "proxmox", paths: ["/vms/9001"] });

    const entries = (await h.audits()).filter((e) => e.planId === applied.id);
    for (const tool of ["apply_change.intent", "apply_change.outcome"]) {
      const entry = entries.find((e) => e.tool === tool);
      const credential = (entry?.args as { credential?: Record<string, unknown> } | undefined)
        ?.credential;
      expect(credential, tool).toMatchObject({ id, kind: "proxmox" });
      expect(Date.parse(String(credential?.expiresAt))).toBeGreaterThan(Date.now());
    }

    const res = await api(h, op, "GET", "/api/credentials");
    expect(res.status).toBe(200);
    const view = credentialsViewSchema.parse(await res.json());
    expect(view.adapters.map((a) => [a.kind, a.adapter, a.mints])).toEqual([
      ["proxmox", "fake", true],
      ["github", "fake", true],
    ]);
    expect(view.recent[0]).toMatchObject({
      id,
      kind: "proxmox",
      planId: applied.id,
      state: "revoked",
    });
  });

  it("never lets the value reach a response, an audit entry, a record or a log line (D8)", async () => {
    const applied = await applyReboot(h, op, 9002);
    expect(applied.body.outcome).toBe("succeeded");
    const id = h.credentials.fakes.proxmox?.revoked().at(-1) ?? "";
    const value = h.credentials.fakes.proxmox?.valueOf(id);
    expect(value).toBeDefined();
    if (value === undefined) return;

    const responses = await Promise.all(
      [
        `/api/plans/${enc(applied.id)}`,
        "/api/plans",
        "/api/audit",
        "/api/credentials",
        `/api/plans/${enc(applied.id)}/log`,
        "/api/timeline",
        "/api/inbox",
      ].map(async (p) => (await api(h, op, "GET", p)).text()),
    );
    const records = JSON.stringify([
      ...(await h.store.query("credential", {}, { limit: 100 })).items,
      ...(await h.audits()),
    ]);
    const everything = [...responses, records, logs.join("\n"), JSON.stringify(applied.body)];
    for (const text of everything) expect(text).not.toContain(value);
    // The id is there, so the check proves something.
    expect(responses.join("\n")).toContain(id);
  });

  it("fails closed: no credential, no write, credentials.unavailable", async () => {
    const before = h.hypervisor.credentialIds().length;
    const fake = h.credentials.fakes.proxmox;
    if (!fake) throw new Error("no fake broker");
    fake.failIssue = true;
    try {
      const applied = await applyReboot(h, op, 9001);
      expect(applied.body.outcome).toBe("failed");
      const plan = (await (await api(h, op, "GET", `/api/plans/${enc(applied.id)}`)).json()) as {
        outcomeMessage: string | null;
      };
      expect(plan.outcomeMessage).toContain("credentials.unavailable");
      expect(h.hypervisor.credentialIds().length).toBe(before);
    } finally {
      fake.failIssue = false;
    }
  });
});

describe("with the defaults", () => {
  let h: Harness;
  let op: Operator;
  beforeAll(async () => {
    h = await startHarness();
    op = await operatorOf(h);
  });
  afterAll(async () => {
    await h.close();
  });

  it("lists static adapters, mints nothing and adds no credential to the audit (SC1)", async () => {
    const applied = await applyReboot(h, op, 9001);
    expect(applied.body.outcome).toBe("succeeded");
    expect(h.hypervisor.credentialIds()).toEqual([]);
    for (const e of (await h.audits()).filter((a) => a.planId === applied.id)) {
      expect(JSON.stringify(e.args ?? null)).not.toContain("credential");
    }
    const view = credentialsViewSchema.parse(
      await (await api(h, op, "GET", "/api/credentials")).json(),
    );
    expect(view.adapters.map((a) => [a.kind, a.adapter, a.mints])).toEqual([
      ["proxmox", "static", false],
      ["github", "static", false],
    ]);
    expect(view.recent).toEqual([]);
  });

  it("answers an operator only", async () => {
    const anonymous = await h.app.request("/api/credentials");
    expect(anonymous.status).toBe(401);
  });

  it("offers no revoke-retry job kind until a broker mints", async () => {
    expect(h.credentials.job).toBeNull();
  });
});

describe("the retry job", () => {
  it("exists and is registered when a broker mints", async () => {
    const h = await startHarness({ configEnv: { IP_BROKER_PROXMOX: "fake" } });
    try {
      expect(h.credentials.job?.id).toBe("credentials.revoke-retry");
      const op = await operatorOf(h);
      const res = await api(h, op, "POST", "/api/schedules", {
        title: "Retry credential revocations",
        jobKind: "credentials.revoke-retry",
        input: {},
        cadence: { kind: "every", n: 5, unit: "minutes" },
      });
      expect(res.status).toBe(201);
    } finally {
      await h.close();
    }
  });
});
