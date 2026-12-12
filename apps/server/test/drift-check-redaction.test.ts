// Spec 073 FR-012, SC-003: a secret the runners were given (env values), a literal secret in a
// declared file, and attribute values in an IaC plan are run through a scheduled drift check end to
// end, and no planted string appears in the check record, any stored record, the plan a reconcile
// proposed, the Inbox items, the job's summary and rows, the operation results a model would read,
// or the audit log. Only addresses, actions and attribute names survive. The terraform adapter
// runs a fixture script, never a real tool. Values are built at run time and invented.
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type AuditInput,
  createAuditService,
  createDeployRunners,
  createDeployService,
  createDriftCheckJob,
  createDriftCheckService,
  createDriftService,
  createGate,
  createReconciler,
  createReconcileSettingStore,
  INBOX_KINDS,
  invokeOperation,
  type OperationServices,
  operationRegistry,
  type RecordType,
} from "@infra-plane/core";
import { createFakeDeployRunner } from "@infra-plane/deploy-fake";
import { createFakeDesiredState } from "@infra-plane/desired-fake";
import { createTerraformRunner } from "@infra-plane/iac-terraform";
import { createMemoryStore } from "@infra-plane/store-memory";
import { afterAll, describe, expect, it } from "vitest";

// Built at run time so the secret scanner does not read a literal as a credential.
const ENV_SECRET = ["placeholder", "env", "secret", "7e2a"].join("-");
const FILE_SECRET = ["placeholder", "file", "secret", "7e2a"].join("-");
const ATTR_BEFORE = ["placeholder", "attr", "before", "7e2a"].join("-");
const ATTR_AFTER = ["placeholder", "attr", "after", "7e2a"].join("-");
const NEVER = [ENV_SECRET, FILE_SECRET, ATTR_BEFORE, ATTR_AFTER];

const H = "docker-example-01";
// The IaC runner checks the run deadline (clock + budget) against the real time, so the clock is
// the real time: a fixed instant made every plan fail once the wall clock passed it.
const NOW = new Date();
const compose = (tag: string, extra = "") =>
  `services:\n  web:\n    image: registry.example.internal/shop/web:${tag}\n${extra}`;

const dirs: string[] = [];
afterAll(async () => {
  await Promise.all(dirs.map((d) => rm(d, { recursive: true, force: true })));
});

/** A fake `terraform` that behaves by the name of the directory it runs in and leaks on purpose. */
const fixture = async () => {
  const dir = await mkdtemp(join(tmpdir(), "drift-redaction-"));
  dirs.push(dir);
  const bin = join(dir, "terraform");
  await writeFile(
    bin,
    [
      "#!/bin/sh",
      'echo "using token $IAC_TOKEN" >&2',
      'case "$(basename "$PWD")" in',
      "  compute)",
      `    echo '{"type":"resource_drift","change":{"resource":{"addr":"example_vm.web"},"action":"update","before":{"memory":2048,"note":"${ATTR_BEFORE}","password":"${ATTR_BEFORE}"},"after":{"memory":4096,"note":"${ATTR_AFTER}","password":"${ATTR_AFTER}"},"before_sensitive":{"password":true},"after_sensitive":{"password":true}}}'`,
      '    echo "refreshing with $IAC_TOKEN"',
      "    exit 2 ;;",
      "  broken)",
      '    echo "fatal: bad credentials $IAC_TOKEN"',
      "    exit 1 ;;",
      "  *) exit 0 ;;",
      "esac",
      "",
    ].join("\n"),
  );
  await chmod(bin, 0o755);
  const roots: Record<string, string> = {};
  for (const name of ["compute", "network", "broken"]) {
    roots[name] = join(dir, name);
    await mkdir(roots[name] as string);
  }
  return { bin, roots };
};

const setup = async () => {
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
  const deployRunner = createFakeDeployRunner({
    id: "fake-runner",
    previews: ["compose-diff", "check-diff"],
    secrets: [ENV_SECRET],
    previewText: {
      "check-diff": `-image: web:1\n+image: web:2\n+ADMIN_PASSWORD: ${FILE_SECRET}\n+note sent ${ENV_SECRET}\n`,
    },
  });
  const runners = createDeployRunners([{ runner: deployRunner, stacks: ["*"] }]);
  const audit = createAuditService(store, () => NOW);
  const gate = createGate({
    store,
    hypervisor: { capabilities: () => ({}) } as never,
    audit,
    adapter: "fake",
    stack: { runners, desired: [desired], journal: deploys },
  });
  const drift = createDriftService({ sources: [desired], clock: () => NOW });
  const fx = await fixture();
  const iac = createTerraformRunner({
    id: "tf",
    envSource: { PATH: process.env.PATH ?? "/usr/bin:/bin", IAC_TOKEN: ENV_SECRET },
    workspaces: ["compute", "network", "broken"].map((id) => ({
      id,
      root: fx.roots[id] as string,
      binary: fx.bin,
      env: ["IAC_TOKEN"],
    })),
  });
  const reconciler = createReconciler({
    gate,
    settings: createReconcileSettingStore(store),
    config: [`${H}/shop`],
    clock: () => NOW,
  });
  const checks = createDriftCheckService({
    store,
    clock: () => NOW,
    drift,
    runners,
    journal: deploys,
    iac: [iac],
    reconcile: reconciler.hook,
  });
  return { store, gate, drift, checks };
};

describe("drift check redaction (FR-012, SC-003)", () => {
  it("keeps every planted secret out of the record, the plan, the Inbox, the operations and the audit log", async () => {
    const { store, gate, drift, checks } = await setup();
    const entries: AuditInput[] = [];
    const job = createDriftCheckJob(checks);
    const jobResult = await job.run(
      {
        runId: "run-1",
        now: NOW,
        deadline: new Date(NOW.getTime() + 600_000),
        signal: new AbortController().signal,
        clock: () => NOW,
        sources: [],
      },
      {},
    );
    // A second run adds no plan and writes no new secret.
    await checks.run();

    const latest = await checks.latestSucceeded();
    expect(latest?.workspaces.map((w) => [w.id, w.state, w.errorWord])).toEqual([
      ["compute", "drifted", null],
      ["network", "in-sync", null],
      ["broken", "failed", "exit-error"],
    ]);

    const report = await drift.report();
    const items = (
      await Promise.all(
        ["drift.detected", "iac.drifted"].map(
          async (id) =>
            (await INBOX_KINDS.find((k) => k.id === id)?.collect({
              now: NOW,
              pendingPlans: [],
              backups: {} as never,
              inventory: {} as never,
              drift: report,
              ...(latest ? { driftCheck: latest } : {}),
            })) ?? [],
        ),
      )
    ).flat();

    const services = {
      gate,
      audit: {
        record: async (input: AuditInput) => {
          entries.push(input);
          return input as never;
        },
      },
      drift,
      driftChecks: checks,
    } as unknown as OperationServices;
    const call = async (id: string, input: unknown) =>
      JSON.stringify(
        await invokeOperation(operationRegistry, id, input, {
          services,
          actor: { kind: "agent", keyId: "k1" } as never,
          surface: "mcp",
        }),
      );
    const viaOperations = [
      await call("get_drift", {}),
      await call("list_drift_checks", {}),
      await call("list_plans", {}),
    ].join("\n");

    const types: RecordType[] = ["drift-check", "plan", "task-log", "deploy", "audit"];
    const stored = await Promise.all(
      types.map(async (t) => (await store.query(t, {}, { limit: 500 })).items),
    );
    const plans = (await gate.listPlans({}, { limit: 50 })).items;
    const everything = JSON.stringify({
      checks: await checks.list(),
      stored,
      plans,
      items,
      jobResult,
      entries,
    });

    // One plan only, proposed by the first run and kept by the second.
    expect(plans.filter((p) => p.action === "stack.deploy")).toHaveLength(1);
    for (const s of NEVER) {
      expect(everything).not.toContain(s);
      expect(viaOperations).not.toContain(s);
    }
    // Still legible: names and words survive, values do not.
    expect(everything).toContain("ADMIN_PASSWORD: ***");
    expect(everything).toContain("example_vm.web");
    expect(everything).toContain("memory");
    expect(everything).toContain("(sensitive)");
    expect(everything).not.toContain("2048");
    expect(everything).not.toContain("4096");
    expect(items.map((i) => i.kind).sort()).toEqual(["drift.detected", "iac.drifted"]);
    expect(viaOperations).toContain('"workspaces"');
  });
});
