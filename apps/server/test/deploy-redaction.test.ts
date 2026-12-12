// Spec 058 FR-006 and SC-002: a secret the runner was given (an env value) and a literal secret in a
// declared compose file are run through a deploy end to end, and neither string appears in the plan,
// its previews, the task log, the deploy records, the Timeline, the Inbox, the operation results a
// model would read, or the audit log. Both the fake runner and the exec runner are covered; the
// exec runner runs a fixture script, never a real tool. Fixtures are invented placeholders.
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type AuditService,
  createAuditService,
  createDeployEventSource,
  createDeployRunners,
  createDeployService,
  createGate,
  type DeployRunnerPort,
  INBOX_KINDS,
  invokeOperation,
  type OperationServices,
  operationRegistry,
} from "@infra-plane/core";
import { createScriptRunner } from "@infra-plane/deploy-exec";
import { createFakeDeployRunner } from "@infra-plane/deploy-fake";
import { createFakeDesiredState } from "@infra-plane/desired-fake";
import { createMemoryStore } from "@infra-plane/store-memory";
import { afterAll, describe, expect, it } from "vitest";

// Built at run time so the secret scanner does not read a literal as a credential.
const ENV_SECRET = ["placeholder", "env", "secret", "4c1d"].join("-");
const FILE_SECRET = ["placeholder", "file", "secret", "4c1d"].join("-");
const NEVER = [ENV_SECRET, FILE_SECRET];

const H = "docker-example-01";
const operator = {
  kind: "operator",
  subject: "op-1",
  issuer: "https://idp.example.internal",
} as const;
const compose = (tag: string, extra = "") =>
  `services:\n  web:\n    image: registry.example.internal/shop/web:${tag}\n${extra}`;
const dirs: string[] = [];
afterAll(async () => {
  await Promise.all(dirs.map((d) => rm(d, { recursive: true, force: true })));
});

/** A script that prints its secret env value and fails after, like a leaky playbook would. */
const leakyScript = async (): Promise<string> => {
  const dir = await mkdtemp(join(tmpdir(), "deploy-redaction-"));
  dirs.push(dir);
  const path = join(dir, "leaky.sh");
  await writeFile(
    path,
    [
      "#!/bin/sh",
      'echo "TASK [login] ***"',
      'echo "logging in with $DEPLOY_TOKEN"',
      'echo "fatal: [h]: FAILED! => token $DEPLOY_TOKEN was refused"',
      "exit 2",
      "",
    ].join("\n"),
  );
  await chmod(path, 0o755);
  return path;
};

const build = async (runner: DeployRunnerPort) => {
  const store = createMemoryStore();
  const desired = createFakeDesiredState({
    id: "repo",
    stacks: [{ host: H, stack: "shop", units: [{ name: "web", image: "x" }] }],
    revisions: {
      [`${H}/shop`]: [
        { revision: "rev1", files: [{ path: "shop/compose.yaml", content: compose("1") }] },
        {
          revision: "rev2",
          files: [
            {
              path: "shop/compose.yaml",
              content: compose("2", `    environment:\n      ADMIN_PASSWORD: ${FILE_SECRET}\n`),
            },
          ],
        },
      ],
    },
  });
  const deploys = createDeployService({ store });
  // An earlier success, so the diff compares rev1 with rev2.
  const first = await deploys.begin({
    host: H,
    stack: "shop",
    revision: "rev1",
    previousRevision: null,
    runnerId: "r",
    kind: "deploy",
    planId: "urn:infra-plane:plan:old",
    actor: "Op",
    startedAt: "2026-12-11T10:00:00.000Z",
  });
  await deploys.finish(first.id, {
    outcome: "succeeded",
    finishedAt: "2026-12-11T10:01:00.000Z",
    eventCount: 0,
    lastEvents: [],
    message: "",
  });
  const audit: AuditService = createAuditService(store, () => new Date());
  const gate = createGate({
    store,
    // The gate needs a hypervisor only for VM plans; deploys never call it.
    hypervisor: { capabilities: () => ({}) } as never,
    audit,
    adapter: "fake",
    stack: {
      runners: createDeployRunners([{ runner, stacks: ["*"] }]),
      desired: [desired],
      journal: deploys,
    },
  });
  return { store, gate, deploys, audit };
};

const run = async (runner: DeployRunnerPort) => {
  const { store, gate, deploys, audit } = await build(runner);
  const caller = { actor: operator, surface: "ui" } as const;
  const plan = await gate.planChange(caller, { action: "stack.deploy", host: H, stack: "shop" });
  const approved = await gate.approve(operator, "Op", plan.id, plan.version);
  const done = await gate.applyChange(caller, approved.id, { waitSec: 30 });
  await gate.idle();

  const services = { gate, deploys, audit } as unknown as OperationServices;
  const call = async (id: string, input: unknown) => {
    const r = await invokeOperation(operationRegistry, id, input, {
      services,
      actor: { kind: "agent", keyId: "k1" } as never,
      surface: "mcp",
    });
    return JSON.stringify(r);
  };
  const failures = await deploys.failures();
  const timeline = await createDeployEventSource(deploys).list({ limit: 100 });
  const inbox = await INBOX_KINDS.find((k) => k.id === "deploy.failed")?.collect({
    now: new Date(),
    pendingPlans: [],
    backups: {} as never,
    inventory: {} as never,
    failedDeploys: failures,
  });
  const auditRows = (await store.query("audit", {}, { limit: 500 })).items;
  return {
    done,
    everything: JSON.stringify({
      plan: await gate.getPlan(plan.id),
      list: (await gate.listPlans({}, { limit: 50 })).items,
      taskLog: await gate.taskLog(plan.id),
      records: await deploys.list(H, "shop"),
      timeline,
      inbox,
      audit: auditRows,
    }),
    viaOperations: [
      await call("get_plan", { planId: plan.id }),
      await call("get_task_log", { planId: plan.id }),
      await call("list_plans", {}),
      await call("list_deploys", { host: H, stack: "shop" }),
    ].join("\n"),
    plan,
  };
};

describe("deploy redaction (FR-006, SC-002)", () => {
  it("keeps a compose secret out of the plan preview and everything after, with the fake runner", async () => {
    const runner = createFakeDeployRunner({
      id: "fake-runner",
      secrets: [ENV_SECRET],
      script: [
        { kind: "task-start", text: "TASK [login]" },
        { kind: "ok", text: `logged in with ${ENV_SECRET}` },
        { kind: "line", text: "retrying with token=abc123plainvalue" },
      ],
      previewText: { "check-diff": `would send ${ENV_SECRET}` },
    });
    const r = await run(runner);
    expect(r.done.outcome).toBe("succeeded");
    // The diff still shows that the line changed, with its value hidden.
    expect(r.plan.previews?.find((p) => p.kind === "compose-diff")?.text).toContain(
      "ADMIN_PASSWORD: ***",
    );
    for (const s of [...NEVER, "abc123plainvalue"]) {
      expect(r.everything).not.toContain(s);
      expect(r.viaOperations).not.toContain(s);
    }
    expect(r.everything).toContain("***");
  });

  it("keeps an env secret out of a failed exec run, its records and the Inbox", async () => {
    const script = await leakyScript();
    const runner = createScriptRunner({
      id: "exec-runner",
      command: [script],
      env: ["DEPLOY_TOKEN"],
      envSource: { PATH: process.env.PATH ?? "/usr/bin:/bin", DEPLOY_TOKEN: ENV_SECRET },
    });
    const r = await run(runner);
    expect(r.done.outcome).toBe("failed");
    for (const s of NEVER) {
      expect(r.everything).not.toContain(s);
      expect(r.viaOperations).not.toContain(s);
    }
    // The failure is still legible: the lines are there, with the value replaced.
    expect(r.everything).toContain("logging in with ***");
    expect(r.everything).toContain("deploy.failed");
    // The operations a model reads served the same redacted lines, not refusals.
    expect(r.viaOperations).toContain("logging in with ***");
    expect(r.viaOperations).toContain('"revision":"rev2"');
  });
});
