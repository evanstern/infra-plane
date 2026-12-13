// Spec 119 SC3, SC4, SC5 (core half): the host.command family. Planning checks the runbook account
// and shows the exact text; nothing runs before approval; apply runs once; exit 0 succeeds and
// anything else fails; output is redacted, cut and stored on its own record, not on the plan or in
// the audit entry; an agent can neither plan nor apply one.
import {
  HOST_COMMAND_OUTPUT_MAX,
  type HostCommandRunView,
  PLAN_ACTIONS,
} from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { isGateError, type PlanRecord } from "../src/domain/plan.js";
import { RISKY_ACTIONS } from "../src/domain/risk.js";
import { agentCaller, type Harness, makeHarness, opCaller, operator } from "./support/harness.js";
import { createStubHostCommand, type StubHostCommand } from "./support/stub-host-command.js";

interface Setup {
  h: Harness;
  port: StubHostCommand;
}

const setup = (accounts?: Record<string, string>): Setup => {
  const port = createStubHostCommand(accounts);
  return { h: makeHarness({ hostCommand: { port } }), port };
};

const PARAMS = { command: "uptime", timeoutSec: 30, runId: "urn:run:1", stepIndex: 2 };

const codeOf = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
  } catch (e) {
    if (isGateError(e)) return e.code;
    throw e;
  }
  return "no error";
};

const plan = (s: Setup, over: Record<string, unknown> = {}, host = "vm:101") =>
  s.h.gate.planChange(opCaller, {
    action: "host.command",
    host,
    params: { ...PARAMS, ...over },
  });

const approveAndApply = async (s: Setup, p: PlanRecord): Promise<PlanRecord> => {
  const approved = await s.h.gate.approve(operator, "Op", p.id, p.version);
  const applied = await s.h.gate.applyChange(opCaller, approved.id, { waitSec: 5 });
  await s.h.gate.idle();
  return s.h.gate.getPlan(applied.id);
};

const resultOf = async (s: Setup, planId: string) =>
  s.h.store.get<HostCommandRunView & { id: string; version: number; createdAt: Date }>(
    "host-command-run",
    planId,
  );

describe("host.command in the tables", () => {
  it("is the last plan action but node.updates.refresh and cert.renew, and unguarded by a safety snapshot", () => {
    expect(PLAN_ACTIONS.at(-6)).toBe("host.command");
    expect(RISKY_ACTIONS["host.command"]).toBe(false);
  });
});

describe("planning host.command (SC3)", () => {
  it("shows host, account, timeout and the exact text, and runs nothing", async () => {
    const s = setup();
    const p = await plan(s, { command: "echo 'it works'" });
    expect(p.action).toBe("host.command");
    expect(p.status).toBe("pending");
    expect(p.vmid).toBe(101);
    expect(p.target).toMatchObject({
      kind: "host-command",
      entity: "vm:101",
      account: "ip-runbook",
      runId: "urn:run:1",
      stepIndex: 2,
    });
    expect(p.params).toMatchObject({ command: "echo 'it works'", timeoutSec: 30 });
    const text = p.previews?.[0]?.text ?? "";
    expect(p.previews?.[0]?.kind).toBe("host-command");
    expect(text).toContain("host: vm:101");
    expect(text).toContain("account: ip-runbook");
    expect(text).toContain("timeout: 30 s");
    expect(text).toContain("echo 'it works'");
    expect(p.steps.map((x) => x.kind)).toEqual(["host.command"]);
    expect(p.expectedResult).toMatch(/cannot undo/);
    expect(s.port.runs).toEqual([]);
  });

  it("runs nothing while the plan is pending or approved, only on apply", async () => {
    const s = setup();
    const p = await plan(s);
    const approved = await s.h.gate.approve(operator, "Op", p.id, p.version);
    expect(approved.status).toBe("approved");
    expect(s.port.runs).toEqual([]);
    await s.h.gate.applyChange(opCaller, approved.id, { waitSec: 5 });
    await s.h.gate.idle();
    expect(s.port.runs).toHaveLength(1);
  });

  it("a node host is planned too, with no vmid", async () => {
    const s = setup({ "node:pve-example": "ip-runbook" });
    const p = await plan(s, {}, "node:pve-example");
    expect(p.vmid).toBeNull();
    expect(p.target).toMatchObject({ entity: "node:pve-example", vmid: null });
  });

  it("refuses a host with no runbook account as unsupported, saying how to set one up", async () => {
    const s = setup();
    const err = await plan(s, {}, "vm:102").then(
      () => null,
      (e: unknown) => e as Error,
    );
    expect(isGateError(err) && err.code).toBe("unsupported");
    expect(err?.message).toMatch(/no runbook account on vm:102/);
    expect(err?.message).toMatch(/Settings, Host access/);
  });

  it("refuses bad input: an empty command, a bad timeout, a bad host, missing run context", async () => {
    const s = setup();
    expect(await codeOf(plan(s, { command: "" }))).toBe("bad-input");
    expect(await codeOf(plan(s, { timeoutSec: 0 }))).toBe("bad-input");
    expect(await codeOf(plan(s, { timeoutSec: 601 }))).toBe("bad-input");
    expect(await codeOf(plan(s, { command: "x".repeat(4001) }))).toBe("bad-input");
    expect(await codeOf(plan(s, {}, "web-1"))).toBe("bad-input");
    expect(
      await codeOf(
        s.h.gate.planChange(opCaller, { action: "host.command", host: "vm:101", params: {} }),
      ),
    ).toBe("bad-input");
  });

  it("is refused as unsupported when host commands are off (no port wired)", async () => {
    const h = makeHarness();
    const code = await codeOf(
      h.gate.planChange(opCaller, { action: "host.command", host: "vm:101", params: PARAMS }),
    );
    expect(code).toBe("unsupported");
  });
});

describe("agents have no way to run a command (SC5)", () => {
  it("an agent cannot plan one", async () => {
    const s = setup();
    const code = await codeOf(
      s.h.gate.planChange(agentCaller, { action: "host.command", host: "vm:101", params: PARAMS }),
    );
    expect(code).toBe("not-operator");
    expect(s.port.runs).toEqual([]);
  });

  it("an agent cannot apply an approved one", async () => {
    const s = setup();
    const p = await plan(s);
    const approved = await s.h.gate.approve(operator, "Op", p.id, p.version);
    expect(await codeOf(s.h.gate.applyChange(agentCaller, approved.id, { waitSec: 1 }))).toBe(
      "not-operator",
    );
    expect(s.port.runs).toEqual([]);
  });
});

describe("applying host.command (SC4)", () => {
  it("runs once through the port with the exact text and the timeout, and records an exit 0", async () => {
    const s = setup();
    const p = await plan(s, { command: "uptime", timeoutSec: 45 });
    const done = await approveAndApply(s, p);
    expect(s.port.runs).toEqual([{ entity: "vm:101", command: "uptime", timeoutMs: 45_000 }]);
    expect(done.status).toBe("applied");
    expect(done.outcome).toBe("succeeded");
    expect(done.steps[0]?.status).toBe("succeeded");
    const rec = await resultOf(s, p.id);
    expect(rec).toMatchObject({
      planId: p.id,
      entity: "vm:101",
      account: "ip-runbook",
      exitCode: 0,
      durationMs: 7,
      stdout: "ok\n",
      error: null,
    });
  });

  it("a non-zero exit fails the plan and keeps the exit code, stdout and stderr", async () => {
    const s = setup();
    s.port.answer = () => ({ exitCode: 3, stdout: "partial\n", stderr: "boom\n" });
    const done = await approveAndApply(s, await plan(s));
    expect(done.outcome).toBe("failed");
    expect(done.steps[0]?.status).toBe("failed");
    expect(await resultOf(s, done.id)).toMatchObject({
      exitCode: 3,
      stdout: "partial\n",
      stderr: "boom\n",
    });
  });

  it("applying twice runs once: the second apply is refused", async () => {
    const s = setup();
    const p = await plan(s);
    const approved = await s.h.gate.approve(operator, "Op", p.id, p.version);
    await s.h.gate.applyChange(opCaller, approved.id, { waitSec: 5 });
    await s.h.gate.idle();
    expect(await codeOf(s.h.gate.applyChange(opCaller, approved.id, { waitSec: 1 }))).not.toBe(
      "no error",
    );
    expect(s.port.runs).toHaveLength(1);
  });

  it("redacts secrets in the output and cuts each stream at 50,000 characters", async () => {
    const s = setup();
    const token = `ghp_${"a1B2c3D4e5".repeat(4)}`;
    const bearer = `Bearer ${"Zz9".repeat(10)}`;
    const pw = ["hun", "ter22"].join("");
    const keyBody = Buffer.from("not-a-real-key").toString("base64");
    const pem = [
      ["-----BEGIN", "RSA PRIVATE KEY-----"].join(" "),
      keyBody,
      ["-----END", "RSA PRIVATE KEY-----"].join(" "),
    ].join("\n");
    s.port.answer = () => ({
      stdout: `token ${token}\n${pem}\nauth ${bearer}\npassword=${pw}\n${"x".repeat(60_000)}`,
      stderr: `PVEAPIToken=user@pve!t=abcdef-1234\n${"y".repeat(60_000)}`,
      truncated: true,
    });
    const done = await approveAndApply(s, await plan(s));
    const rec = await resultOf(s, done.id);
    for (const leaked of [token, keyBody, bearer, pw, "PVEAPIToken=user"]) {
      expect(`${rec?.stdout}${rec?.stderr}`).not.toContain(leaked);
    }
    expect(rec?.stdout).toContain("[redacted]");
    expect(rec?.stdout.length).toBeLessThanOrEqual(HOST_COMMAND_OUTPUT_MAX);
    expect(rec?.stderr.length).toBeLessThanOrEqual(HOST_COMMAND_OUTPUT_MAX);
    expect(rec?.truncated).toBe(true);
  });

  it("keeps the output off the plan and out of the audit entries, which carry the command and the exit", async () => {
    const s = setup();
    s.port.answer = () => ({ stdout: "SECRET-LOOKING-OUTPUT-1234\n" });
    const done = await approveAndApply(s, await plan(s, { command: "uptime" }));
    expect(JSON.stringify(done)).not.toContain("SECRET-LOOKING-OUTPUT-1234");
    const entries = await s.h.auditEntries();
    expect(JSON.stringify(entries)).not.toContain("SECRET-LOOKING-OUTPUT-1234");
    const intent = entries.find((e) => e.tool === "apply_change.intent");
    expect(intent?.target).toMatchObject({
      entity: "vm:101",
      account: "ip-runbook",
      runId: "urn:run:1",
      stepIndex: 2,
    });
    expect(intent?.args).toMatchObject({ action: "host.command", params: { command: "uptime" } });
    const outcome = entries.find((e) => e.tool === "apply_change.outcome");
    expect(outcome?.reason).toMatch(/exit code 0 after 7 ms/);
  });

  it("a host error word before a result is recorded: definite words fail, a lost link is unknown", async () => {
    for (const [word, outcome] of [
      ["unauthorized", "failed"],
      ["unsupported", "failed"],
      ["host-key-mismatch", "failed"],
      ["unreachable", "unknown"],
      ["timeout", "unknown"],
    ] as const) {
      const s = setup();
      s.port.failWith = word;
      const done = await approveAndApply(s, await plan(s));
      expect(done.outcome).toBe(outcome);
      expect(await resultOf(s, done.id)).toMatchObject({ exitCode: null, error: word });
    }
  });

  it("an account removed after planning is drift, so nothing runs", async () => {
    const s = setup();
    const p = await plan(s);
    const approved = await s.h.gate.approve(operator, "Op", p.id, p.version);
    s.port.accounts.delete("vm:101");
    const code = await codeOf(s.h.gate.applyChange(opCaller, approved.id, { waitSec: 1 }));
    expect(code).not.toBe("no error");
    expect(s.port.runs).toEqual([]);
    expect((await s.h.gate.getPlan(p.id)).status).toBe("invalid");
  });
});
