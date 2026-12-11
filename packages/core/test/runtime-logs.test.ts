// Reading a workload's logs through the runtime inventory (spec 044, R5, FR-009): tail, since,
// substring search over at most 5,000 lines, redaction, the 4 KB cut, follow, and the refusals.
import { describe, expect, it } from "vitest";
import { createRuntimeInventoryService } from "../src/app/runtime-inventory.js";
import { createRuntimeLogs } from "../src/app/runtime-logs.js";
import { GateError } from "../src/domain/plan.js";
import { PortError } from "../src/ports/errors.js";
import type { RuntimeLogLine } from "../src/ports/workload-runtime.js";
import { createStubRuntime, FULL_CAPS, workload } from "./support/stub-runtime.js";

const H = "docker-example-01";
const line = (n: number, text: string): RuntimeLogLine => ({
  at: new Date(1_000_000 + n * 1000),
  workloadId: "c1",
  stream: "stdout",
  text,
});

const setup = (lines: RuntimeLogLine[], caps = FULL_CAPS) => {
  const rt = createStubRuntime(H, [workload(H, "c1")], caps);
  const asked: { tail: number; since?: Date }[] = [];
  rt.logs = async (_id, o) => {
    asked.push(o);
    const floor = o.since?.getTime();
    const from = floor === undefined ? lines : lines.filter((l) => (l.at?.getTime() ?? 0) >= floor);
    return from.slice(-o.tail);
  };
  const inv = createRuntimeInventoryService([{ port: rt }], { clock: () => new Date(0) });
  return { rt, asked, logs: createRuntimeLogs(inv) };
};

const code = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
  } catch (e) {
    if (e instanceof GateError) return e.code;
    throw e;
  }
  return "none";
};

describe("runtime logs", () => {
  it("serves the last 200 lines by default, oldest first", async () => {
    const all = Array.from({ length: 300 }, (_, i) => line(i, `row ${i}`));
    const { logs, asked } = setup(all);
    const page = await logs.read(H, "c1", {});
    expect(page.lines).toHaveLength(200);
    expect(page.lines[0]?.text).toBe("row 100");
    expect(page.lines.at(-1)?.text).toBe("row 299");
    expect(asked[0]?.tail).toBe(200);
    expect(page.truncated).toBe(true);
    expect(page.searchedLines).toBe(200);
  });

  it("is not truncated when the adapter returned fewer lines than asked", async () => {
    const { logs } = setup([line(1, "a"), line(2, "b")]);
    const page = await logs.read(H, "c1", { tail: 50 });
    expect(page.truncated).toBe(false);
    expect(page.lines.map((l) => l.text)).toEqual(["a", "b"]);
  });

  it("search scans the last 5,000 lines and returns the last `tail` matches", async () => {
    const all = Array.from({ length: 6000 }, (_, i) =>
      line(i, i % 2 === 0 ? `even ${i}` : `odd ${i}`),
    );
    const { logs, asked } = setup(all);
    const page = await logs.read(H, "c1", { q: "EVEN", tail: 10 });
    expect(asked[0]?.tail).toBe(5000);
    expect(page.searchedLines).toBe(5000);
    expect(page.truncated).toBe(true);
    expect(page.lines).toHaveLength(10);
    expect(page.lines.at(-1)?.text).toBe("even 5998");
    expect(page.lines.every((l) => l.text.includes("even"))).toBe(true);
  });

  it("passes since to the adapter", async () => {
    const { logs, asked } = setup([line(1, "a"), line(2, "b"), line(3, "c")]);
    const since = new Date(1_000_000 + 2000);
    const page = await logs.read(H, "c1", { since, tail: 50 });
    expect(asked[0]?.since).toEqual(since);
    expect(page.lines.map((l) => l.text)).toEqual(["b", "c"]);
  });

  it("redacts secret-shaped values before they leave the core, and cuts at 4 KB", async () => {
    const { logs } = setup([line(1, "login token=abc123 ok"), line(2, "x".repeat(5000))]);
    const page = await logs.read(H, "c1", {});
    expect(page.lines[0]?.text).toBe("login [redacted] ok");
    const long = page.lines[1]?.text ?? "";
    expect(long.length).toBeLessThan(4200);
    expect(long.endsWith("[line cut]")).toBe(true);
  });

  it("refuses an unknown host, an unknown workload, a missing capability and an unreachable host", async () => {
    const { logs, rt } = setup([]);
    expect(await code(logs.read("nope", "c1", {}))).toBe("runtime.host_not_found");
    rt.logs = async () => {
      throw new PortError("NotFound", "no such container");
    };
    expect(await code(logs.read(H, "zz", {}))).toBe("runtime.workload_not_found");
    rt.logs = async () => {
      throw new PortError("Unreachable", "connect refused");
    };
    expect(await code(logs.read(H, "c1", {}))).toBe("runtime.unreachable");
    const off = setup([], { ...FULL_CAPS, logs: false });
    expect(await code(off.logs.read(H, "c1", {}))).toBe("runtime.unsupported");
    const noFollow = setup([], { ...FULL_CAPS, logsFollow: false });
    expect(
      await code(
        Promise.resolve().then(() =>
          noFollow.logs.follow(H, "c1", { signal: new AbortController().signal }),
        ),
      ),
    ).toBe("runtime.unsupported");
  });

  it("follow yields redacted lines and ends when the signal aborts", async () => {
    const { logs, rt } = setup([]);
    const ac = new AbortController();
    rt.followLogs = async function* (_id, o) {
      yield line(1, "password=hunter2");
      await new Promise<void>((r) => o.signal.addEventListener("abort", () => r()));
    };
    const seen: string[] = [];
    const run = (async () => {
      for await (const l of logs.follow(H, "c1", { signal: ac.signal })) seen.push(l.text);
    })();
    await new Promise((r) => setTimeout(r, 20));
    ac.abort();
    await run;
    expect(seen).toEqual(["[redacted]"]);
  });
});
