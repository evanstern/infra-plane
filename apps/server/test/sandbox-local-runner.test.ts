import { describe, expect, it } from "vitest";
import { createLocalSandboxRunner } from "../src/sandbox-local-runner.js";

const run = createLocalSandboxRunner();
const base = { timeoutSec: 10, maxOutputBytes: 1024 };

describe("local sandbox runner", () => {
  it("runs an argv list without a shell and passes stdin", async () => {
    const r = await run.run(
      [process.execPath, "-e", "process.stdin.pipe(process.stdout)", "$(echo no)"],
      { ...base, stdin: "hello" },
    );
    expect(r).toMatchObject({ exitCode: 0, stdout: "hello", timedOut: false, truncated: false });
  });

  it("reports a failing exit code as a result", async () => {
    const r = await run.run([process.execPath, "-e", "process.exit(3)"], base);
    expect(r.exitCode).toBe(3);
  });

  it("cuts output at the cap", async () => {
    const r = await run.run(
      [process.execPath, "-e", "process.stdout.write('x'.repeat(5000))"],
      base,
    );
    expect(r.stdout.length).toBe(1024);
    expect(r.truncated).toBe(true);
  });

  it("kills a program past its deadline", async () => {
    const r = await run.run([process.execPath, "-e", "setTimeout(()=>{}, 60000)"], {
      ...base,
      timeoutSec: 1,
    });
    expect(r).toMatchObject({ exitCode: -1, timedOut: true });
  });

  it("is unreachable when the program does not exist", async () => {
    await expect(run.run(["/nonexistent/demo-program"], base)).rejects.toMatchObject({
      code: "Unreachable",
    });
  });
});
