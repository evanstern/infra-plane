// TASK-38 T001/T002: the job registry (refuses any effect but read or record) and sources.check.
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { sourcesCheck } from "../src/app/scheduler/jobs/sources-check.js";
import {
  createJobRegistry,
  DEFAULT_JOB_TIMEOUT_MS,
  JOB_KINDS,
  type JobKind,
} from "../src/app/scheduler/jobs.js";
import { PortError } from "../src/ports/errors.js";

const kind = (over: Partial<JobKind> & { effect?: string } = {}): JobKind =>
  ({
    id: "test.noop",
    title: "No-op",
    input: z.object({}),
    effect: "read",
    run: async () => ({ outcome: "succeeded", summary: "ok" }),
    ...over,
  }) as JobKind;

describe("createJobRegistry", () => {
  it("registers read and record kinds and defaults the timeout to 10 minutes", () => {
    const reg = createJobRegistry({
      kinds: [kind(), kind({ id: "test.rec", effect: "record" })],
      sources: [],
    });
    expect(reg.list().map((k) => k.id)).toEqual(["test.noop", "test.rec"]);
    expect(reg.get("test.noop")?.timeoutMs).toBe(DEFAULT_JOB_TIMEOUT_MS);
    expect(DEFAULT_JOB_TIMEOUT_MS).toBe(600_000);
    expect(reg.get("missing")).toBeUndefined();
  });

  it("keeps a timeout a kind declares", () => {
    const reg = createJobRegistry({ kinds: [kind({ timeoutMs: 5 })], sources: [] });
    expect(reg.get("test.noop")?.timeoutMs).toBe(5);
  });

  it("refuses a change effect at startup, and any other effect word", () => {
    for (const effect of ["change", "write", "READ", ""]) {
      expect(() => createJobRegistry({ kinds: [kind({ effect } as never)], sources: [] })).toThrow(
        /effect/,
      );
    }
    expect(() =>
      createJobRegistry({ kinds: [kind({ effect: "change" } as never)], sources: [] }),
    ).toThrow(/test\.noop/);
  });

  it("refuses a duplicate id", () => {
    expect(() => createJobRegistry({ kinds: [kind(), kind()], sources: [] })).toThrow(/duplicate/);
  });

  it("ships sources.check, read-only, in the default list", () => {
    expect(JOB_KINDS.map((k) => k.id)).toContain("sources.check");
    expect(sourcesCheck.effect).toBe("read");
    expect(() => createJobRegistry({ sources: [] })).not.toThrow();
  });
});

const ctxFor = (sources: { name: string; probe: (d: Date) => Promise<unknown> }[]) => {
  const reg = createJobRegistry({ sources });
  let t = 0;
  return {
    now: new Date("2026-03-10T10:00:00Z"),
    deadline: new Date("2026-03-10T10:10:00Z"),
    signal: new AbortController().signal,
    sources: reg.context.sources,
    clock: () => {
      t += 7;
      return new Date(Date.parse("2026-03-10T10:00:00Z") + t);
    },
  };
};

describe("sources.check", () => {
  it("succeeds when every source answered, with name, result and ms per row", async () => {
    const ok = async () => undefined;
    const res = await sourcesCheck.run(
      ctxFor(["hypervisor", "backups", "records", "context"].map((name) => ({ name, probe: ok }))),
      {},
    );
    expect(res.outcome).toBe("succeeded");
    expect(res.summary).toBe("4 of 4 sources answered");
    expect(res.rows).toHaveLength(4);
    for (const row of res.rows ?? []) {
      expect(Object.keys(row).sort()).toEqual(["ms", "name", "result"]);
      expect(row.result).toBe("answered");
      expect(typeof row.ms).toBe("number");
    }
  });

  it("fails when any source did not answer, and leaks no error text, URL or host", async () => {
    const res = await sourcesCheck.run(
      ctxFor([
        { name: "hypervisor", probe: async () => undefined },
        {
          name: "backups",
          probe: async () => {
            throw new PortError(
              "Unreachable",
              "connect ECONNREFUSED https://pve.example.internal:8006",
            );
          },
        },
        {
          name: "records",
          probe: async () => {
            throw new PortError("Forbidden", "token abc123 rejected");
          },
        },
      ]),
      {},
    );
    expect(res.outcome).toBe("failed");
    expect(res.summary).toBe("1 of 3 sources answered");
    expect(res.rows?.map((r) => r.result)).toEqual(["answered", "no answer", "unauthorized"]);
    const text = JSON.stringify(res);
    expect(text).not.toMatch(/example\.internal|ECONNREFUSED|abc123|https?:/);
  });

  it("calls each probe with a deadline and keeps the configured order", async () => {
    const seen: Date[] = [];
    const res = await sourcesCheck.run(
      ctxFor([
        { name: "a", probe: async (d) => void seen.push(d) },
        { name: "b", probe: async (d) => void seen.push(d) },
      ]),
      {},
    );
    expect(seen).toHaveLength(2);
    expect(seen.every((d) => d instanceof Date)).toBe(true);
    expect(res.rows?.map((r) => r.name)).toEqual(["a", "b"]);
  });

  const T = Date.parse("2026-03-10T10:00:00Z");
  it("treats a probe that outlives the job deadline as no answer", async () => {
    const ctx = ctxFor([{ name: "slow", probe: () => new Promise(() => undefined) }]);
    const res = await sourcesCheck.run(
      { ...ctx, clock: () => new Date(T), deadline: new Date(T + 20) },
      {},
    );
    expect(res.outcome).toBe("failed");
    expect(res.summary).toBe("0 of 1 sources answered");
  });

  it("succeeds with a plain line when no source is configured", async () => {
    const res = await sourcesCheck.run(ctxFor([]), {});
    expect(res.outcome).toBe("succeeded");
    expect(res.summary).toBe("no sources configured");
  });
});
