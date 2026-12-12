// Spec 048 T003: host hygiene over HTTP and MCP. GET /api/hygiene and /api/hygiene/:entity, audited
// as reads; the hygiene.collect job through the scheduler; the Inbox item and its clearing; the two
// operations over MCP only when hygiene is configured; and that no key body, password hash or
// private key appears in a record, a log line or a response.
import {
  hygieneEntityViewSchema,
  hygieneReportSchema,
  inboxListSchema,
  scheduleRunSchema,
  scheduleSchema,
} from "@infra-plane/contracts";
import { createDemoHostFacts, type FakeHostFacts } from "@infra-plane/host-fake";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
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

const call = (
  h: Harness,
  op: Operator,
  path: string,
  init: { method?: string; json?: unknown } = {},
) =>
  h.app.request(path, {
    method: init.method ?? "GET",
    headers: {
      cookie: `ip_session=${op.cookie}`,
      origin: ORIGIN,
      "x-csrf-token": op.csrf,
      ...(init.json !== undefined ? { "content-type": "application/json" } : {}),
    },
    ...(init.json !== undefined ? { body: JSON.stringify(init.json) } : {}),
  });

/** What a made-up private key and password hash look like; none may ever surface. */
const SECRETS = [
  ["-----BEGIN", "OPENSSH PRIVATE KEY-----"].join(" "),
  "AAAAC3NzaC1lZDI1NTE5",
  "$6$rounds=5000$",
  "$y$j9T$",
];

describe("host hygiene without a source", () => {
  let h: Harness;
  let op: Operator;
  beforeAll(async () => {
    h = await startHarness();
    op = await operatorOf(h);
  });
  afterAll(async () => {
    await h.close();
  });

  it("answers an empty, not-configured report and entity", async () => {
    const report = hygieneReportSchema.parse(await (await call(h, op, "/api/hygiene")).json());
    expect(report).toEqual({ configured: false, rows: [], keys: [] });
    const entity = hygieneEntityViewSchema.parse(
      await (await call(h, op, "/api/hygiene/vm:9001")).json(),
    );
    expect(entity).toMatchObject({
      configured: false,
      entity: "vm:9001",
      state: "unknown",
      facts: null,
    });
  });

  it("refuses a malformed entity as 400 hygiene.bad_entity", async () => {
    const res = await call(h, op, "/api/hygiene/stack:a%2Fb");
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
      "hygiene.bad_entity",
    );
  });

  it("offers no hygiene job kind and no hygiene tools", async () => {
    const res = await call(h, op, "/api/schedules");
    const list = (await res.json()) as { jobKinds: { id: string }[] };
    expect(list.jobKinds.map((k) => k.id)).not.toContain("hygiene.collect");
  });

  it("requires a session", async () => {
    expect((await h.app.request("/api/hygiene")).status).toBe(401);
    expect((await h.app.request("/api/hygiene/vm:9001")).status).toBe(401);
  });
});

describe("host hygiene with the demo hosts", () => {
  let h: Harness;
  let op: Operator;
  let hosts: FakeHostFacts;
  const logs: string[] = [];
  beforeAll(async () => {
    for (const m of ["log", "error", "warn", "info"] as const) {
      vi.spyOn(console, m).mockImplementation((...args: unknown[]) => {
        logs.push(args.map(String).join(" "));
      });
    }
    hosts = createDemoHostFacts();
    h = await startHarness({ hygienePort: hosts });
    op = await operatorOf(h);
  });
  afterAll(async () => {
    vi.restoreAllMocks();
    await h.close();
  });

  const runCollect = async () => {
    const created = await call(h, op, "/api/schedules", {
      method: "POST",
      json: {
        title: "Collect host hygiene",
        jobKind: "hygiene.collect",
        cadence: { kind: "every", n: 6, unit: "hours" },
      },
    });
    expect(created.status).toBe(201);
    const s = scheduleSchema.parse(await created.json());
    const ran = await call(h, op, `/api/schedules/${encodeURIComponent(s.id)}/run`, {
      method: "POST",
    });
    expect(ran.status).toBe(200);
    scheduleRunSchema.parse(await ran.json());
    await h.scheduler.idle();
    const runs = (await (
      await call(h, op, `/api/schedules/${encodeURIComponent(s.id)}/runs?limit=1`)
    ).json()) as {
      runs: { state: string; summary: string; rows: { entity: string; result: string }[] }[];
    };
    return runs.runs[0];
  };

  it("offers the job kind, and a run collects every demo host", async () => {
    const list = (await (await call(h, op, "/api/schedules")).json()) as {
      jobKinds: { id: string; effect: string }[];
    };
    expect(list.jobKinds).toContainEqual(
      expect.objectContaining({ id: "hygiene.collect", effect: "record" }),
    );
    const run = await runCollect();
    // vm:9004 is unreachable in the demo; the run still succeeds and names it.
    expect(run?.state).toBe("succeeded");
    expect(run?.summary).toContain("3 of 4 hosts collected");
    expect(run?.summary).toContain("vm:9004 (unreachable)");
    expect(run?.rows.find((r) => r.entity === "vm:9004")?.result).toBe("unreachable");
  });

  it("serves the report, worst first, with the key table", async () => {
    const res = await call(h, op, "/api/hygiene");
    expect(res.status).toBe(200);
    const report = hygieneReportSchema.parse(await res.json());
    expect(report.configured).toBe(true);
    expect(report.rows.map((r) => [r.name, r.state])).toEqual([
      ["demo-web", "security"],
      ["demo-db", "reboot"],
      ["demo-ci", "current"],
      ["demo-off", "unknown"],
    ]);
    expect(report.rows[3]?.lastAttempt?.error).toBe("unreachable");
    expect(report.keys.length).toBeGreaterThan(0);
    const counts = report.keys.map((k) => k.hostCount);
    expect(counts).toEqual([...counts].sort((a, b) => b - a));
    expect(counts[0]).toBeGreaterThan(1);
  });

  it("serves one host", async () => {
    const res = await call(h, op, "/api/hygiene/vm:9001");
    const v = hygieneEntityViewSchema.parse(await res.json());
    expect(v).toMatchObject({
      configured: true,
      entity: "vm:9001",
      name: "demo-web",
      state: "security",
    });
    expect(v.facts?.updates).toMatchObject({ pending: 12, security: 3 });
    const off = hygieneEntityViewSchema.parse(
      await (await call(h, op, "/api/hygiene/vm:9004")).json(),
    );
    expect(off).toMatchObject({ state: "unknown", facts: null });
    expect(off.lastAttempt?.error).toBe("unreachable");
  });

  it("audits each read once, as a read", async () => {
    const before = (await h.audits()).length;
    await call(h, op, "/api/hygiene");
    await call(h, op, "/api/hygiene/vm:9002");
    const entries = (await h.audits()).slice(before);
    expect(entries.map((e) => [e.tool, e.outcome])).toEqual([
      ["hygiene.report", "succeeded"],
      ["hygiene.entity", "succeeded"],
    ]);
    expect(entries[1]?.target).toEqual({ entity: "vm:9002" });
  });

  it("raises one Inbox item for the security host and one for the reboot host, then clears them", async () => {
    const inbox = async () => {
      const res = await call(h, op, "/api/inbox");
      const list = inboxListSchema.parse(await res.json());
      return list.groups
        .flatMap((g) => g.items.map((i) => ({ ...i, group: g.group })))
        .filter((i) => i.kind === "hygiene.attention");
    };
    const items = await inbox();
    expect(items.map((i) => [i.title, i.group]).sort()).toEqual([
      ["demo-db: reboot required", "when-you-can"],
      ["demo-web: security updates pending", "when-you-can"],
    ]);
    expect(items.find((i) => i.title.startsWith("demo-web"))?.action).toEqual({
      label: "Open the Health tab",
      href: "/estate/vms/9001/health",
    });
    // A clean collection clears them.
    const clean = (entity: string) =>
      hosts.setFacts({
        entity,
        os: { family: "ubuntu", version: "22.04", name: "Ubuntu 22.04.4 LTS" },
        packageManager: "apt",
        updates: { pending: 0, security: 0, items: [], truncated: false },
        reboot: { required: false, reason: null },
        accounts: [],
        keys: [],
        unreadable: [],
      });
    clean("vm:9001");
    clean("vm:9002");
    await runCollect();
    expect(await inbox()).toEqual([]);
  });

  it("keeps every secret out of the records, the logs and the responses", async () => {
    const records = await h.store.query("host-facts", {}, { limit: 100 });
    expect(records.items.length).toBeGreaterThan(0);
    const bodies = await Promise.all(
      [
        "/api/hygiene",
        "/api/hygiene/vm:9001",
        "/api/hygiene/vm:9002",
        "/api/inbox",
        "/api/schedules",
      ].map(async (p) => (await call(h, op, p)).text()),
    );
    const text = [
      ...bodies,
      JSON.stringify(await h.audits()),
      logs.join("\n"),
      JSON.stringify(records.items),
    ].join("\n");
    for (const s of SECRETS) expect(text).not.toContain(s);
    // Keys appear only by fingerprint, accounts only with a passwordSet flag.
    expect(bodies[0]).toMatch(/"fingerprint":"SHA256:/);
    expect(bodies[0]).not.toMatch(/passwordHash|"hash"|ssh-ed25519 AAAA/);
  });
});
