// Spec 119: the fake host-command adapter and the demo's runbook account on vm:9004.
import { hostCommandContract } from "@infra-plane/core/test/contract";
import { describe, expect, it } from "vitest";
import {
  createDemoHostCommand,
  createFakeHostCommand,
  DEMO_RUNBOOK_ACCOUNT,
  DEMO_RUNBOOK_COMMAND,
} from "../src/index.js";

const later = () => new Date(Date.now() + 60_000);

hostCommandContract("host-fake", async () => {
  const port = createFakeHostCommand({
    targets: [
      { entity: "vm:9001", account: "ip-runbook" },
      { entity: "vm:9002", account: "ip-runbook" },
    ],
    outputs: { loud: { stdout: "x".repeat(60_000) } },
  });
  port.setError("vm:9002", "unreachable");
  return {
    port,
    good: { entity: "vm:9001" },
    okCommand: "uptime",
    failCommand: { command: "false", exitCode: 1 },
    loudCommand: "loud",
    failing: { target: { entity: "vm:9002" }, word: "unreachable" as const },
    cleanup: async () => {},
  };
});

describe("demo host command", () => {
  it("has a runbook account on vm:9004 only, and its one command prints a fixed line", async () => {
    const port = createDemoHostCommand();
    expect(port.targets()).toEqual([{ entity: "vm:9004", account: DEMO_RUNBOOK_ACCOUNT }]);
    const r = await port.run(
      { entity: "vm:9004" },
      { command: DEMO_RUNBOOK_COMMAND, timeoutMs: 5000 },
      later(),
    );
    expect(r.exitCode).toBe(0);
    expect(r.stdout).toContain("load average");
  });

  it("exits non-zero for a command containing false, and says what ran", async () => {
    const port = createDemoHostCommand();
    const r = await port.run(
      { entity: "vm:9004" },
      { command: "test -f /x || false", timeoutMs: 5000 },
      later(),
    );
    expect(r.exitCode).toBe(1);
    expect(port.runs).toEqual([{ entity: "vm:9004", command: "test -f /x || false" }]);
  });
});
