// Spec 076 T010 (FR-012): a credential the IaC tool sees (its environment) and echoes (stderr, JSON
// diagnostics, the saved plan file) appears nowhere an operator, an agent or a log could see it:
// not in the speculative or saved plan results, the gate's plan and task log, the apply records,
// the timeline events, errors, nor console output. The tool is the fake script of the
// iac-terraform tests; no real terraform runs and no host is contacted. The secret is built at
// run time.
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createAuditService,
  createGate,
  createProvisioningEventSource,
  createProvisioningService,
  type GateCaller,
} from "@infra-plane/core";
import { createTerraformRunner } from "@infra-plane/iac-terraform";
import { createMemoryStore } from "@infra-plane/store-memory";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const SECRET = ["placeholder", "tool", randomTag()].join("-");
function randomTag(): string {
  return Math.random().toString(36).slice(2, 14).padEnd(12, "x");
}
const BIN_DIR = fileURLToPath(
  new URL("../../../packages/iac-terraform/test/fixtures/bin", import.meta.url),
);
const NOW = new Date("2026-12-12T10:00:00.000Z");
const operator = { kind: "operator", subject: "op-1", issuer: "https://idp.test" } as const;
const caller: GateCaller = { actor: operator, surface: "ui" };

const sinks: string[] = [];
beforeEach(() => {
  sinks.length = 0;
  for (const name of ["log", "info", "warn", "error", "debug"] as const) {
    vi.spyOn(console, name).mockImplementation((...a: unknown[]) => {
      sinks.push(a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" "));
    });
  }
  for (const stream of [process.stdout, process.stderr]) {
    vi.spyOn(stream, "write").mockImplementation(((c: unknown) => {
      sinks.push(String(c));
      return true;
    }) as never);
  }
});
afterEach(() => {
  vi.restoreAllMocks();
});

const git = (cwd: string, ...args: string[]): string =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", ...args], {
    cwd,
    encoding: "utf8",
  }).trim();

const asText = (v: unknown): string => (typeof v === "string" ? v : JSON.stringify(v));

const setup = async (dir: string, files: Record<string, string> = {}) => {
  const root = join(dir, "ws");
  await mkdir(join(root, "vms"), { recursive: true });
  await writeFile(join(root, "fake-mode"), "provision");
  await writeFile(join(root, "vms", "web-a.tf"), "resource placeholder\n");
  for (const [name, text] of Object.entries(files)) await writeFile(join(root, name), text);
  git(root, "init", "-q");
  git(root, "add", "vms");
  git(root, "commit", "-q", "-m", "first");
  const revision = git(root, "rev-parse", "HEAD");
  const planDir = join(dir, "plans");
  await mkdir(planDir);
  const runner = createTerraformRunner({
    id: "tf",
    envSource: { PATH: `${BIN_DIR}:${process.env.PATH ?? "/usr/bin:/bin"}`, FAKE_SECRET: SECRET },
    apply: true,
    planDir,
    workspaces: [{ id: "main", root, env: ["FAKE_SECRET"] }],
  });
  const store = createMemoryStore();
  const provisioning = createProvisioningService({
    store,
    clock: () => NOW,
    profiles: [],
    iac: [runner],
    hypervisor: { capabilities: () => ({}) } as never,
  });
  const gate = createGate({
    store,
    hypervisor: { capabilities: () => ({}) } as never,
    audit: createAuditService(store, () => NOW),
    clock: () => NOW,
    adapter: "fake",
    iac: { provisioning },
  });
  return { root, revision, runner, store, provisioning, gate };
};

const dump = async (store: ReturnType<typeof createMemoryStore>): Promise<string> => {
  const out: unknown[] = [];
  for (const type of ["plan", "task-log", "iac-apply", "vm-proposal", "audit"] as const) {
    out.push((await store.export(type, null)).items);
  }
  return asText(out);
};

describe("the IaC tool's credential never leaves the runner (FR-012)", () => {
  it("a speculative plan, a saved plan, an apply and its records hold no secret", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ip-iac-redact-"));
    try {
      const s = await setup(dir);
      const seen: string[] = [];
      seen.push(
        asText(
          await s.runner.speculativePlan?.(
            "main",
            [{ path: "vms/web-b.tf", content: "resource placeholder\n" }],
            new Date(Date.now() + 30_000),
          ),
        ),
      );
      const plan = await s.gate.planChange(caller, {
        action: "iac.apply",
        params: { workspace: "main", revision: s.revision },
      });
      seen.push(asText(plan));
      const approved = await s.gate.approve(operator, "Op", plan.id, plan.version);
      const done = await s.gate.applyChange(caller, approved.id);
      seen.push(asText(done), asText(await s.gate.taskLog(plan.id)));
      expect(done.outcome).toBe("succeeded");
      seen.push(asText(await s.provisioning.listApplies()));
      seen.push(asText(await createProvisioningEventSource(s.provisioning).list({ limit: 20 })));
      seen.push(await dump(s.store));
      const everything = [...seen, ...sinks].join("\n");
      expect(everything).not.toContain(SECRET);
      expect(everything.length).toBeGreaterThan(200);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("a failed apply and a locked plan keep the tool's stderr out of results, errors and records", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ip-iac-redact-"));
    try {
      const s = await setup(dir);
      const seen: string[] = [];
      const plan = await s.gate.planChange(caller, {
        action: "iac.apply",
        params: { workspace: "main", revision: s.revision },
      });
      const approved = await s.gate.approve(operator, "Op", plan.id, plan.version);
      await writeFile(join(s.root, "fake-apply-fail"), "");
      const failed = await s.gate.applyChange(caller, approved.id);
      expect(failed.outcome).toBe("failed");
      seen.push(asText(failed), asText(await s.gate.taskLog(plan.id)));
      seen.push(asText(await s.provisioning.listApplies()));

      await writeFile(join(s.root, "vms", "web-c.tf"), "fake-error: locked\n");
      const err = await s.gate
        .planChange(caller, {
          action: "iac.apply",
          params: { workspace: "main", revision: s.revision },
        })
        .then(
          () => "no error",
          (e: unknown) => `${(e as Error).name}: ${(e as Error).message} ${asText(e)}`,
        );
      expect(err).toContain("locked");
      seen.push(err, await dump(s.store));
      const everything = [...seen, ...sinks].join("\n");
      expect(everything).not.toContain(SECRET);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
