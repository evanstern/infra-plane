// Spec 067 T001: in-guest drill checks over the app. A drill with a database check that names a
// secret passes, and a grep over the plan, its steps, the proof, the audit and every log line finds
// the variable name and never the value (SC-002). An advisory failure leaves the proof passed, and
// start-up refuses declared checks when the adapter cannot exec.
import { createFakeDrillTarget, fakeExit } from "@infra-plane/drill-fake";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { DrillSubjectEntry } from "../src/config.js";
import { loadConfig } from "../src/config.js";
import { buildDrills } from "../src/drill-wiring.js";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

const SECRET = "Zx9-drill-secret-value-4471";

const DECLARATIONS: DrillSubjectEntry[] = [
  {
    subject: "vm:9001",
    bootTimeoutSec: 60,
    files: [],
    checks: [
      {
        kind: "database",
        engine: "mysql",
        database: "shop",
        query: "select count(*) from orders",
        secret: { env: "MYSQL_DRILL_PASSWORD" },
      },
      { kind: "http", url: "http://localhost:8080/health", bodyMatches: "ok" },
      { kind: "command", argv: ["false"], required: false, retrySec: 0 },
    ],
  },
];

let h: Harness;
let cookie = "";
let csrf = "";
const logged: string[] = [];

const api = (method: string, path: string, body?: unknown) =>
  h.app.request(path, {
    method,
    headers: {
      cookie: `ip_session=${cookie}`,
      origin: ORIGIN,
      "x-csrf-token": csrf,
      "content-type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

beforeAll(async () => {
  h = await startHarness({
    drillPort: createFakeDrillTarget({
      fallback: "passes",
      exec: [
        {
          when: "mysql",
          steps: [
            (req) =>
              req.env.MYSQL_PWD === SECRET
                ? // A client that echoes the password in its output, to test the scrubbing.
                  fakeExit(0, `42\n`, `warning: using password ${SECRET}`)
                : fakeExit(1, "", "Access denied"),
          ],
        },
        { when: "localhost:8080", steps: [fakeExit(0, "ok\n200")] },
        { when: "false", steps: [fakeExit(1)] },
      ],
    }),
    drillDeclarations: DECLARATIONS,
    drillEnv: { MYSQL_DRILL_PASSWORD: SECRET },
  });
  const r = await signIn(h, "operator@example.internal");
  cookie = r.cookie ?? "";
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${cookie}` },
  });
  csrf = ((await ctx.json()) as { csrfToken: string }).csrfToken;
});
afterEach(() => vi.restoreAllMocks());

const capture = (): void => {
  for (const fn of ["log", "info", "warn", "error", "debug"] as const) {
    vi.spyOn(console, fn).mockImplementation((...a: unknown[]) => {
      logged.push(a.map(String).join(" "));
    });
  }
  vi.spyOn(process.stdout, "write").mockImplementation(((c: unknown) => {
    logged.push(String(c));
    return true;
  }) as never);
  vi.spyOn(process.stderr, "write").mockImplementation(((c: unknown) => {
    logged.push(String(c));
    return true;
  }) as never);
};

describe("a drill with a database check that names a secret", () => {
  it("passes with an advisory failure listed, and no record, audit entry, log or evidence holds the value (SC-002)", async () => {
    capture();
    const created = await api("POST", "/api/plans", { action: "drill.run", vmid: 9001 });
    expect(created.status).toBe(201);
    const plan = (await created.json()) as { id: string; version: number; expectedResult: string };
    expect(plan.expectedResult).toContain("with secret MYSQL_DRILL_PASSWORD");
    expect(plan.expectedResult).toContain("advisory");
    await api("POST", `/api/plans/${encodeURIComponent(plan.id)}/approve`, {
      planVersion: plan.version,
    });
    const applied = await api("POST", `/api/plans/${encodeURIComponent(plan.id)}/apply`, {
      waitSec: 20,
    });
    const done = (await applied.json()) as { status: string; outcome: string };
    expect(done).toMatchObject({ status: "applied", outcome: "succeeded" });

    const drills = (await (await api("GET", "/api/drills?subject=vm:9001")).json()) as {
      declared: { checks: { kind: string; login: string | null; required: boolean }[] }[];
      drills: {
        proof: { outcome: string } | null;
        failedChecks: string[];
        checks: { name: string; status: string; required: boolean; detail: string }[];
      }[];
    };
    expect(drills.declared[0]?.checks).toEqual([
      expect.objectContaining({ kind: "database", login: "with secret MYSQL_DRILL_PASSWORD" }),
      expect.objectContaining({ kind: "http", login: null }),
      expect.objectContaining({ kind: "command", required: false }),
    ]);
    const d = drills.drills[0];
    expect(d?.proof?.outcome).toBe("passed");
    expect(d?.failedChecks).toEqual(["command false (advisory)"]);
    expect(d?.checks.map((c) => [c.name, c.status])).toEqual([
      ["boot", "passed"],
      ["agent", "passed"],
      ["database mysql", "passed"],
      ["http http://localhost:8080/health", "passed"],
      ["command false", "failed"],
    ]);
    expect(d?.checks[2]?.detail).toBe("1 row, first value 42");

    const detail = await (await api("GET", `/api/plans/${encodeURIComponent(plan.id)}`)).text();
    const subject = await (await api("GET", "/api/backups/subjects/vm:9001")).text();
    const everything = [
      JSON.stringify(created),
      detail,
      subject,
      JSON.stringify(drills),
      JSON.stringify(await h.audits()),
      logged.join("\n"),
    ].join("\n");
    expect(everything).not.toContain(SECRET);
    // The reference name is what the records hold.
    expect(detail).toContain("MYSQL_DRILL_PASSWORD");
    expect(subject).toContain("database mysql: 1 row");
  });

  it("an unset secret fails that check without running it, and a required failure fails the proof", async () => {
    const bare = await startHarness({
      drillPort: createFakeDrillTarget({ fallback: "passes" }),
      drillDeclarations: DECLARATIONS,
      drillEnv: {},
    });
    try {
      const r = await signIn(bare, "operator@example.internal");
      const ctx = await bare.app.request("/__test/web-context", {
        headers: { cookie: `ip_session=${r.cookie}` },
      });
      const token = ((await ctx.json()) as { csrfToken: string }).csrfToken;
      const call = (method: string, path: string, body?: unknown) =>
        bare.app.request(path, {
          method,
          headers: {
            cookie: `ip_session=${r.cookie}`,
            origin: ORIGIN,
            "x-csrf-token": token,
            "content-type": "application/json",
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        });
      const plan = (await (
        await call("POST", "/api/plans", { action: "drill.run", vmid: 9001 })
      ).json()) as { id: string; version: number };
      await call("POST", `/api/plans/${encodeURIComponent(plan.id)}/approve`, {
        planVersion: plan.version,
      });
      await call("POST", `/api/plans/${encodeURIComponent(plan.id)}/apply`, { waitSec: 20 });
      const list = (await (await call("GET", "/api/drills?subject=vm:9001")).json()) as {
        drills: { proof: { outcome: string } | null; checks: { detail: string }[] }[];
      };
      expect(list.drills[0]?.proof?.outcome).toBe("failed");
      expect(list.drills[0]?.checks[2]?.detail).toBe("secret MYSQL_DRILL_PASSWORD is not set");
    } finally {
      await bare.close();
    }
  });
});

describe("start-up refusal when the adapter cannot exec", () => {
  it("names the subject, the check and the docs section", () => {
    const port = createFakeDrillTarget();
    const noExec = { ...port, capabilities: () => ({ ...port.capabilities(), exec: false }) };
    const config = {
      ...loadConfig({
        IP_PUBLIC_URL: "http://localhost:8080",
        IP_DATABASE_URL: "postgres://ip:ip-db-pass@db.example.internal/ip",
        IP_SESSION_SECRET: "s3cr3t-value-that-is-long-enough-123456",
        IP_OIDC_ISSUER: "https://id.example.internal",
        IP_OIDC_CLIENT_ID: "infra-plane",
        IP_OIDC_CLIENT_SECRET: "client-secret-value",
        IP_OIDC_OPERATOR_GROUP: "ops",
        IP_HYPERVISOR: "fake",
        IP_DRILL: "fake",
      }),
    };
    const withChecks = {
      ...config,
      drill: { source: "fake", declarationsFile: null, declarations: DECLARATIONS },
    } as never;
    expect(() =>
      buildDrills(withChecks, { store: {} as never, clock: () => new Date(), port: noExec }),
    ).toThrow(/"vm:9001": checks\[0\] \(database\).*cannot run commands.*In-guest checks/);
  });
});
