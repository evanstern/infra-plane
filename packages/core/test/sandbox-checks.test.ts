// Spec 181 T006 (SC2, SC5): the sandbox check on stack, IaC and proxy plans. A stack deploy plan
// with a compose recipe carries a `sandbox-check` preview with evidence: passed for valid files,
// failed with the excerpt for invalid ones; the plan stays approvable; with no sandbox nothing is
// added. The sandbox itself is a scripted stub; the service, audit chain and gate are real.
import type { SandboxRecipe } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { createAuditService } from "../src/app/audit-service.js";
import { createDeployRunners } from "../src/app/deploy-runners.js";
import { createSandboxChecks } from "../src/app/sandbox/checks.js";
import { createSandboxService } from "../src/app/sandbox/service.js";
import type { AuditEntry } from "../src/domain/audit.js";
import { makeHarness, opCaller, operator } from "./support/harness.js";
import { createMiniStore } from "./support/mini-store.js";
import { createMemoryJournal, createStubDeployRunner } from "./support/stub-deploy.js";
import { createStubDesired, declared } from "./support/stub-desired.js";
import { createStubRuntime, workload } from "./support/stub-runtime.js";
import { createStubSandbox } from "./support/stub-sandbox.js";

const H = "docker-example-01";
const S = "shop";
const GOOD = "services:\n  web:\n    image: registry.example.internal/shop/web:2\n";
const BAD = "services:\n  web:\n    image:\n";

const recipe: SandboxRecipe = {
  id: "compose",
  applies: { family: "stack" },
  image: "check-tools",
  files: "declared",
  workdir: "/work",
  argv: ["docker", "compose", "config", "-q"],
};

const rig = (recipes: readonly SandboxRecipe[], content = GOOD) => {
  const store = createMiniStore();
  const clock = () => new Date("2026-12-17T10:00:00.000Z");
  const audit = createAuditService(store, clock, { readWindowSec: 0 });
  const port = createStubSandbox();
  port.onExec = (argv, files) => {
    if (argv[0] !== "docker") return undefined;
    const text = files.get("/work/shop/compose.yaml") ?? "";
    return /image:\s*\n/.test(text)
      ? { exitCode: 1, stderr: "services.web.image must be a string" }
      : { exitCode: 0 };
  };
  const service = createSandboxService({
    port,
    store,
    audit,
    guard: {
      check: async () => ({ decision: "pass", reasons: [], spans: [], adapter: "t", ms: 0 }),
    },
    maxOpen: 2,
    defaults: { cpu: 1, memoryMb: 512, diskMb: 2048, idleSec: 600 },
    execTimeoutSec: 60,
    clock,
  });
  const checks = createSandboxChecks({ service, recipes, execTimeoutSec: 60, clock });
  const runner = createStubDeployRunner();
  const desired = createStubDesired("repo", [declared("repo", H, S, [["web", "x"]])]);
  desired.revisions[`${H}/${S}`] = [
    { revision: "rev2", files: [{ path: "shop/compose.yaml", content }] },
  ];
  const rt = createStubRuntime(H, [
    workload(H, "c1", {
      stack: S,
      image: { ref: "registry.example.internal/shop/web:1", digest: null },
    }),
  ]);
  const h = makeHarness({
    runtimes: new Map([[H, { port: rt, vmid: null }]]),
    stack: {
      runners: createDeployRunners([{ runner, stacks: [`${H}/*`] }]),
      desired: [desired],
      journal: createMemoryJournal(),
      sandbox: checks,
    },
  });
  const rows = async () =>
    (await store.query<AuditEntry>("audit", {}, { limit: 100 })).items.sort(
      (a, b) => a.seq - b.seq,
    );
  return { h, port, rows, checks };
};

const plan = (h: ReturnType<typeof rig>["h"]) =>
  h.gate.planChange(opCaller, { action: "stack.deploy", host: H, stack: S });

describe("sandbox check on a stack plan", () => {
  it("carries a passed sandbox-check for valid files, and closes the sandbox", async () => {
    const { h, port, rows } = rig([recipe], GOOD);
    const p = await plan(h);
    const check = p.previews?.find((x) => x.kind === "sandbox-check");
    expect(check).toMatchObject({ ok: true, error: null });
    expect(check?.sandbox).toMatchObject({
      kind: "sandbox-check",
      recipe: "compose",
      passed: true,
      exitCode: 0,
      sandboxKind: "stub",
    });
    expect(port.live.size).toBe(0);
    expect(port.execs[0]).toMatchObject({
      argv: ["docker", "compose", "config", "-q"],
      cwd: "/work",
    });
    const tools = (await rows()).map((r) => r.tool);
    expect(tools).toEqual(
      expect.arrayContaining(["sandbox.open", "sandbox.exec", "sandbox.close"]),
    );
  });

  it("carries a failed sandbox-check with the excerpt for invalid files, and stays approvable", async () => {
    const { h } = rig([recipe], BAD);
    const p = await plan(h);
    const ev = p.previews?.find((x) => x.kind === "sandbox-check")?.sandbox;
    expect(ev).toMatchObject({ passed: false, exitCode: 1 });
    expect(ev?.excerpt).toContain("services.web.image must be a string");
    expect(p.status).toBe("pending");
    const approved = await h.gate.approve(operator, "Op", p.id, p.version);
    expect(approved.status).toBe("approved");
  });

  it("with no recipe for the family nothing is added, and nothing is opened", async () => {
    const { h, port } = rig([{ ...recipe, applies: { family: "iac" } }]);
    const p = await plan(h);
    expect(p.previews?.some((x) => x.kind === "sandbox-check")).toBe(false);
    expect(port.execs).toEqual([]);
  });

  it("with no sandbox at all (IP_SANDBOX unset) the plan has no sandbox preview", async () => {
    const h = makeHarness({
      runtimes: new Map(),
      stack: {
        runners: createDeployRunners([{ runner: createStubDeployRunner(), stacks: [`${H}/*`] }]),
        desired: [
          (() => {
            const d = createStubDesired("repo", [declared("repo", H, S, [["web", "x"]])]);
            d.revisions[`${H}/${S}`] = [
              { revision: "rev2", files: [{ path: "a.yaml", content: GOOD }] },
            ];
            return d;
          })(),
        ],
        journal: createMemoryJournal(),
      },
    });
    const p = await plan(h);
    expect(p.previews?.some((x) => x.kind === "sandbox-check")).toBe(false);
  });

  it("a sandbox that cannot open gives a failed preview, never a failed plan", async () => {
    const { h, port } = rig([recipe]);
    port.failOpen = true;
    const p = await plan(h);
    const check = p.previews?.find((x) => x.kind === "sandbox-check");
    expect(check?.ok).toBe(false);
    expect(check?.error).toContain("could not be opened");
    expect(check?.sandbox).toBeUndefined();
    expect(p.status).toBe("pending");
  });

  it("puts no secret in the sandbox: assignments of secret names are redacted before the put", async () => {
    const { h, port } = rig(
      [recipe],
      `${GOOD}    environment:\n      DB_PASSWORD: hunter2-real-value\n`,
    );
    await plan(h);
    const put = [...port.files.values()].map((b) => new TextDecoder().decode(b)).join("");
    expect(put).not.toContain("hunter2-real-value");
    expect(put).toContain("DB_PASSWORD");
  });

  it("runs the steps of a recipe in order, stops at the first that does not pass, honours passExitCodes", async () => {
    const { checks, port } = rig([
      {
        ...recipe,
        id: "tf",
        applies: { family: "iac" },
        argv: ["terraform", "init", "-backend=false"],
        // biome-ignore lint/suspicious/noThenProperty: a recipe key, never awaited
        then: [
          ["terraform", "validate"],
          ["terraform", "fmt", "-check"],
        ],
        passExitCodes: [0, 3],
      },
    ]);
    port.onExec = (argv) =>
      argv[1] === "validate" ? { exitCode: 1, stderr: "Error: bad" } : undefined;
    const files = [{ path: "main.tf", content: "resource {}" }];
    const [p] = await checks.run({ family: "iac", name: "ws", declared: files, rendered: [] });
    expect(p?.sandbox).toMatchObject({ passed: false, exitCode: 1, recipe: "tf" });
    expect(port.execs.map((e) => e.argv[1])).toEqual(["init", "validate"]);
    port.onExec = (argv) => (argv[1] === "validate" ? { exitCode: 3 } : undefined);
    const [q] = await checks.run({ family: "iac", name: "ws", declared: files, rendered: [] });
    expect(q?.sandbox?.passed).toBe(true);
  });

  it("a recipe for proxy files reads the rendered files; a plan with none gets a failed preview", async () => {
    const { checks, port } = rig([
      {
        ...recipe,
        id: "nginx",
        applies: { family: "proxy" },
        files: "rendered",
        argv: ["nginx", "-t"],
      },
    ]);
    const [ok] = await checks.run({
      family: "proxy",
      name: "edge",
      declared: [],
      rendered: [{ path: "web.yml", content: "http: {}" }],
    });
    expect(ok?.sandbox?.passed).toBe(true);
    expect([...port.files.keys()].some((k) => k.endsWith(":/work/web.yml"))).toBe(true);
    const [none] = await checks.run({ family: "proxy", name: "edge", declared: [], rendered: [] });
    expect(none).toMatchObject({ ok: false });
    expect(none?.error).toContain("no rendered files");
  });

  it("refuses a file path that climbs out of the workdir", async () => {
    const { checks, port } = rig([recipe]);
    const [p] = await checks.run({
      family: "stack",
      name: "x",
      declared: [{ path: "../etc/x", content: "a" }],
      rendered: [],
    });
    expect(p?.ok).toBe(false);
    expect(port.live.size).toBe(0);
  });

  it("a recipe for another runner does not apply", () => {
    const { checks } = rig([{ ...recipe, applies: { family: "stack", runner: "ansible" } }]);
    expect(checks.applies("stack", "compose")).toBe(false);
    expect(checks.applies("stack", "ansible")).toBe(true);
  });
});
