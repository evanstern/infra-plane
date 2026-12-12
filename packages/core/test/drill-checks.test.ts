// Spec 067 T001: the in-guest checks. Drivers (argv, env, output), the http client fallback, retry,
// timeout, the credential rule and the output limits, against a scripted `exec`.
import { describe, expect, it } from "vitest";
import {
  DATABASE_DRIVERS,
  type DrillCheck,
  type DrillExecRequest,
  type DrillExecResult,
  describeCheck,
  EVIDENCE_LIMIT,
  isRequired,
  parseRows,
  runExecCheck,
} from "../src/index.js";

type Exec = (req: DrillExecRequest, n: number) => DrillExecResult;

const exited = (exitCode: number, stdout = "", stderr = ""): DrillExecResult => ({
  kind: "exited",
  exitCode,
  stdout,
  stderr,
});

/** Runs a check against a scripted exec on a virtual clock; records every request. */
const run = async (
  check: Extract<DrillCheck, { kind: "command" | "http" | "database" }>,
  exec: Exec,
  secrets: Record<string, string> = {},
) => {
  const calls: DrillExecRequest[] = [];
  let t = 1_000_000;
  const result = await runExecCheck(check, {
    exec: async (req) => {
      calls.push(req);
      return exec(req, calls.length);
    },
    secrets,
    now: () => t,
    sleep: async (ms) => {
      t += ms;
    },
    pauseMs: 1000,
  });
  return { result, calls, elapsedMs: t - 1_000_000 };
};

const pg = (over: object = {}): DrillCheck =>
  ({
    kind: "database",
    engine: "postgres",
    query: "select count(*) from orders",
    ...over,
  }) as never;

describe("database drivers", () => {
  it("postgres: psql argv with the query as one argument, peer login by runAs", async () => {
    const { result, calls } = await run(
      pg({ database: "shop", runAs: "postgres", user: "app" }) as never,
      () => exited(0, "1824\n"),
    );
    expect(calls).toHaveLength(1);
    expect(calls[0]?.argv).toEqual([
      "psql",
      "-X",
      "-w",
      "-A",
      "-t",
      "-q",
      "-v",
      "ON_ERROR_STOP=1",
      "-F",
      "\t",
      "-U",
      "app",
      "-d",
      "shop",
      "-c",
      "select count(*) from orders",
    ]);
    expect(calls[0]?.runAs).toBe("postgres");
    expect(calls[0]?.env).toEqual({});
    expect(result.status).toBe("passed");
    expect(result.detail).toBe("1 row, first value 1824");
    expect(result.evidence).toBe("rows: 1\nfirst value: 1824");
  });

  it("mysql: mysql batch argv; the password goes in MYSQL_PWD only", async () => {
    const { result, calls } = await run(
      {
        kind: "database",
        engine: "mysql",
        database: "shop",
        query: "select 1",
        secret: { env: "DB_PW" },
      },
      () => exited(0, "1\n"),
      { DB_PW: "hunter2-value" },
    );
    expect(calls[0]?.argv).toEqual([
      "mysql",
      "--batch",
      "--skip-column-names",
      "-D",
      "shop",
      "-e",
      "select 1",
    ]);
    expect(calls[0]?.env).toEqual({ MYSQL_PWD: "hunter2-value" });
    expect(JSON.stringify(calls[0]?.argv)).not.toContain("hunter2-value");
    expect(result.status).toBe("passed");
  });

  it("postgres: the password goes in PGPASSWORD only", async () => {
    const { calls } = await run(
      pg({ secret: { env: "PG_DRILL_PASSWORD" } }) as never,
      () => exited(0, "5\n"),
      { PG_DRILL_PASSWORD: "s3cret-pg" },
    );
    expect(calls[0]?.env).toEqual({ PGPASSWORD: "s3cret-pg" });
    expect(JSON.stringify(calls[0]?.argv)).not.toContain("s3cret-pg");
  });

  it("sqlite: sqlite3 read-only with the file path, no password variable", async () => {
    const { result, calls } = await run(
      { kind: "database", engine: "sqlite", database: "/var/db/app.db", query: "select 1" },
      () => exited(0, "1\n"),
    );
    expect(calls[0]?.argv).toEqual([
      "sqlite3",
      "-batch",
      "-readonly",
      "-noheader",
      "-separator",
      "\t",
      "/var/db/app.db",
      "select 1",
    ]);
    expect(result.status).toBe("passed");
    const withSecret = await run(
      {
        kind: "database",
        engine: "sqlite",
        database: "/x",
        query: "select 1",
        secret: { env: "X" },
      },
      () => exited(0, "1\n"),
      { X: "v" },
    );
    expect(withSecret.result.status).toBe("failed");
    expect(withSecret.calls).toHaveLength(0);
  });

  it("the registry names the three engines", () => {
    expect(Object.keys(DATABASE_DRIVERS).sort()).toEqual(["mysql", "postgres", "sqlite"]);
  });

  it("parses rows: count and the first cell only", () => {
    expect(parseRows("")).toEqual({ rows: 0, first: null });
    expect(parseRows("a\tb\nc\td\n")).toEqual({ rows: 2, first: "a" });
    expect(parseRows("1824\n")).toEqual({ rows: 1, first: "1824" });
  });

  it("rowsAtLeast and valueMatches decide the outcome", async () => {
    const three = () => exited(0, "a\nb\nc\n");
    expect((await run(pg({ rowsAtLeast: 3 }) as never, three)).result.detail).toBe(
      "3 rows, first value a",
    );
    const few = await run(pg({ rowsAtLeast: 4, retrySec: 0 }) as never, three);
    expect(few.result.status).toBe("failed");
    expect(few.result.detail).toContain("expected at least 4");
    const bad = await run(pg({ valueMatches: "^\\d+$", retrySec: 0 }) as never, three);
    expect(bad.result.status).toBe("failed");
    expect(bad.result.detail).toContain("did not match");
    const good = await run(pg({ valueMatches: "^[a-c]$" }) as never, three);
    expect(good.result.status).toBe("passed");
  });

  it("keeps only the count and the first cell, cut to 200 characters, never whole rows", async () => {
    const { result } = await run(pg() as never, () =>
      exited(0, `${"x".repeat(500)}\tSECOND-COLUMN\nSECOND-ROW\n`),
    );
    expect(result.evidence).toBe(`rows: 2\nfirst value: ${"x".repeat(200)}`);
    expect(result.detail).not.toContain("SECOND");
    expect(result.detail.length).toBeLessThanOrEqual(200);
  });

  it("a missing client is final: psql not found, no retry", async () => {
    const a = await run(pg() as never, () => ({ kind: "not-found" }));
    expect(a.result.detail).toBe("psql not found");
    expect(a.calls).toHaveLength(1);
    const b = await run(pg() as never, () => exited(127, "", "runuser: failed to execute psql"));
    expect(b.result.detail).toBe("psql not found");
    expect(b.calls).toHaveLength(1);
  });

  it("a failing query is retried until the window closes, then names the error line", async () => {
    const { result, calls, elapsedMs } = await run(pg({ retrySec: 5 }) as never, () =>
      exited(2, "", "psql: error: connection refused\nmore"),
    );
    expect(result.status).toBe("failed");
    expect(result.detail).toBe("query failed (exit 2): psql: error: connection refused");
    expect(calls.length).toBeGreaterThan(1);
    expect(elapsedMs).toBeLessThanOrEqual(5000);
  });
});

describe("http checks", () => {
  const http = (over: object = {}) =>
    ({ kind: "http", url: "http://localhost:8080/health", ...over }) as never;

  it("runs curl in the guest and reads the status after the body", async () => {
    const { result, calls } = await run(http({ bodyMatches: "ok" }), () => exited(0, "ok\n200"));
    expect(calls[0]?.argv).toEqual([
      "curl",
      "-sS",
      "-m",
      "30",
      "-w",
      "\\n%{http_code}",
      "--",
      "http://localhost:8080/health",
    ]);
    expect(result).toMatchObject({ status: "passed", detail: "status 200, body matched" });
  });

  it("falls back to wget when curl is absent and reads the status from the headers", async () => {
    const { result, calls } = await run(http(), (req) =>
      req.argv[0] === "curl"
        ? { kind: "not-found" }
        : exited(0, "ok", "  HTTP/1.1 301 Moved\n  HTTP/1.1 200 OK\n"),
    );
    expect(calls.map((c) => c.argv[0])).toEqual(["curl", "wget"]);
    expect(result.detail).toBe("status 200");
  });

  it("fails with 'no HTTP client in the guest' when both are missing, without retrying", async () => {
    const { result, calls } = await run(http(), () => ({ kind: "not-found" }));
    expect(result).toMatchObject({ status: "failed", detail: "no HTTP client in the guest" });
    expect(calls).toHaveLength(2);
  });

  it("a 500 is retried for retrySec, then fails naming the status", async () => {
    const { result, calls, elapsedMs } = await run(http({ retrySec: 10 }), () =>
      exited(0, "boom\n500"),
    );
    expect(result).toMatchObject({ status: "failed", detail: "status 500, expected 200" });
    expect(calls.length).toBeGreaterThan(2);
    expect(elapsedMs).toBeLessThanOrEqual(10_000);
  });

  it("a slow service passes on a later attempt", async () => {
    const { result, calls } = await run(http({ retrySec: 30 }), (_r, n) =>
      n < 3 ? exited(7, "", "curl: (7) Failed to connect") : exited(0, "ok\n200"),
    );
    expect(result.status).toBe("passed");
    expect(calls).toHaveLength(3);
  });

  it("honours status and timeoutSec", async () => {
    const { result, calls } = await run(http({ status: 204, timeoutSec: 5 }), () =>
      exited(0, "\n204"),
    );
    expect(calls[0]?.timeoutSec).toBe(5);
    expect(calls[0]?.argv.slice(2, 4)).toEqual(["-m", "5"]);
    expect(result.status).toBe("passed");
  });
});

describe("command checks", () => {
  const cmd = (over: object = {}) =>
    ({ kind: "command", argv: ["systemctl", "is-active", "app"], ...over }) as never;

  it("passes on the expected exit code and output; the argv stays a list", async () => {
    const { result, calls } = await run(cmd({ stdoutMatches: "^active", runAs: "root" }), () =>
      exited(0, "active\n"),
    );
    expect(calls[0]).toMatchObject({
      argv: ["systemctl", "is-active", "app"],
      runAs: "root",
      env: {},
    });
    expect(result.detail).toBe("exit 0, output matched");
  });

  it("fails on another exit code and keeps stdout and stderr as evidence", async () => {
    const { result } = await run(cmd({ retrySec: 0 }), () => exited(3, "inactive\n", "reason"));
    expect(result).toMatchObject({
      status: "failed",
      detail: "exit 3, expected 0",
    });
    expect(result.evidence).toContain("inactive");
  });

  it("expects a custom exit code", async () => {
    const { result } = await run(cmd({ exitCode: 3 }), () => exited(3, "inactive\n"));
    expect(result.status).toBe("passed");
  });

  it("times out per attempt and reports it", async () => {
    const { result } = await run(cmd({ retrySec: 0, timeoutSec: 4 }), () => ({ kind: "timeout" }));
    expect(result.detail).toBe("timed out after 4 s");
  });

  it("is failed with 'the guest agent did not answer' when exec has no agent", async () => {
    const { result } = await run(cmd({ retrySec: 0 }), () => ({ kind: "no-agent" }));
    expect(result.detail).toBe("the guest agent did not answer");
  });

  it("keeps at most 1 KB of evidence", async () => {
    const { result } = await run(cmd(), () => exited(0, "y".repeat(5000)));
    expect(result.evidence?.length).toBe(EVIDENCE_LIMIT);
  });
});

describe("the credential rule", () => {
  it("an unset secret fails that check without running it", async () => {
    const { result, calls } = await run(
      pg({ secret: { env: "PG_DRILL_PASSWORD" } }) as never,
      () => exited(0, "1\n"),
      {},
    );
    expect(calls).toHaveLength(0);
    expect(result).toMatchObject({
      status: "failed",
      detail: "secret PG_DRILL_PASSWORD is not set",
    });
  });

  it("removes the value from every string, even when the client echoes it", async () => {
    const { result } = await run(
      pg({ secret: { env: "PW" }, retrySec: 0 }) as never,
      () => exited(2, "row s3cret-value\n", "FATAL: password s3cret-value rejected"),
      { PW: "s3cret-value" },
    );
    expect(JSON.stringify(result)).not.toContain("s3cret-value");
    expect(result.evidence).toContain("[redacted]");
  });
});

describe("required and advisory", () => {
  it("a check is required unless it says otherwise; the old kinds always are", () => {
    expect(isRequired({ kind: "boot" })).toBe(true);
    expect(isRequired(pg() as never)).toBe(true);
    expect(isRequired(pg({ required: false }) as never)).toBe(false);
  });

  it("describes how a check logs in for the plan preview", () => {
    expect(describeCheck(pg({ runAs: "postgres" }) as never)).toContain("as local user postgres");
    expect(describeCheck(pg({ secret: { env: "PG_DRILL_PASSWORD" } }) as never)).toContain(
      "with secret PG_DRILL_PASSWORD",
    );
    expect(describeCheck(pg({ required: false }) as never)).toContain("advisory");
  });
});
