// Spec 076 T005: speculative plan in a temp copy (R2), saved plan and apply (R3), JSON progress
// (R1) and revision, against the fake tool scripts. No real terraform or tofu runs.
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PortError } from "@infra-plane/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createTerraformRunner,
  type TerraformWorkspaceConfig,
  terraformApplyArgv,
  terraformSavedPlanArgv,
  terraformSpeculativeArgv,
} from "../src/index.js";
import { envSource, future, makeRoots, type Roots, SECRET } from "./support.js";

let roots: Roots;
beforeAll(async () => {
  roots = await makeRoots();
});
afterAll(async () => {
  await roots.cleanup();
});

let n = 0;
const make = async (
  opts: {
    apply?: boolean;
    planTtlSec?: number;
    ws?: Partial<TerraformWorkspaceConfig>;
    log?: boolean;
  } = {},
) => {
  n += 1;
  const root = await roots.root(`p${n}`, "provision");
  await mkdir(join(root, "vms"), { recursive: true });
  await writeFile(join(root, "vms", "web-a.tf"), "resource placeholder\n");
  const planDir = join(roots.dir, `plans${n}`);
  await mkdir(planDir);
  const log = join(roots.dir, `argv${n}.log`);
  const runner = createTerraformRunner({
    id: "tf",
    envSource: envSource(opts.log ? { FAKE_LOG: log } : {}),
    apply: opts.apply ?? true,
    planDir,
    ...(opts.planTtlSec === undefined ? {} : { planTtlSec: opts.planTtlSec }),
    workspaces: [
      {
        id: "w",
        root,
        env: opts.log ? ["FAKE_SECRET", "FAKE_LOG"] : ["FAKE_SECRET"],
        ...opts.ws,
      },
    ],
  });
  return { runner, root, planDir, log };
};

const planned = async (r: Awaited<ReturnType<typeof make>>) => {
  const p = await r.runner.plan?.("w", future());
  if (p?.state !== "planned") throw new Error(`plan ${JSON.stringify(p)}`);
  return p;
};

const exists = (p: string) =>
  stat(p).then(
    () => true,
    () => false,
  );

describe("argument vectors", () => {
  const w = { id: "w", root: "/x", binary: "tofu", varFiles: ["a.tfvars"] };
  it("are fixed, non-interactive and never carry an auto-approve", () => {
    expect(terraformSpeculativeArgv(w)).toEqual([
      "tofu",
      "plan",
      "-input=false",
      "-no-color",
      "-lock=false",
      "-detailed-exitcode",
      "-json",
      "-var-file=a.tfvars",
    ]);
    expect(terraformSavedPlanArgv(w, "/p/f")).toEqual([
      "tofu",
      "plan",
      "-input=false",
      "-no-color",
      "-detailed-exitcode",
      "-json",
      "-out=/p/f",
      "-var-file=a.tfvars",
    ]);
    expect(terraformApplyArgv(w, "/p/f")).toEqual([
      "tofu",
      "apply",
      "-input=false",
      "-no-color",
      "-json",
      "/p/f",
    ]);
    for (const a of [
      terraformSpeculativeArgv(w),
      terraformSavedPlanArgv(w, "f"),
      terraformApplyArgv(w, "f"),
    ]) {
      expect(a).not.toContain("-auto-approve");
      expect(a).not.toContain("-destroy");
    }
  });
});

describe("speculativePlan", () => {
  it("plans a temp copy with the overlay, leaving the checkout untouched and the copy deleted", async () => {
    const r = await make({ log: true });
    const before = await readdir(tmpdir());
    const out = await r.runner.speculativePlan?.(
      "w",
      [{ path: "vms/db-b.tf", content: "resource placeholder\n" }],
      future(),
    );
    expect(out?.state).toBe("planned");
    if (out?.state !== "planned") return;
    expect(out.summary.changes.map((c) => c.addr).sort()).toEqual([
      "fake_vm.db-b",
      "fake_vm.web-a",
    ]);
    expect(await exists(join(r.root, "vms", "db-b.tf"))).toBe(false);
    expect(await exists(join(r.root, "fake-state"))).toBe(false);
    const after = await readdir(tmpdir());
    expect(after.filter((x) => x.startsWith("iac-spec-") && !before.includes(x))).toEqual([]);
    const log = await readFile(r.log, "utf8");
    // init first (no .terraform in the copy), then the plan with -lock=false and no -out.
    expect(log).toContain("cmd:init -input=false -no-color");
    expect(log).toContain("cmd:plan -input=false -no-color -lock=false -detailed-exitcode -json");
    expect(log).not.toContain("-out=");
    expect(log).not.toContain("apply");
  });

  it("skips init when the root already has .terraform", async () => {
    const r = await make({ log: true });
    await mkdir(join(r.root, ".terraform"));
    await r.runner.speculativePlan?.("w", [], future());
    const log = await readFile(r.log, "utf8");
    expect(log).not.toContain("cmd:init");
    expect(log).toContain("cmd:plan");
  });

  it("does not copy .git and honours copyExclude", async () => {
    const r = await make({ ws: { copyExclude: [".git", "secret-dir"] } });
    await mkdir(join(r.root, "secret-dir"));
    await writeFile(join(r.root, "secret-dir", "vms.tf"), "x");
    await mkdir(join(r.root, ".git"));
    const out = await r.runner.speculativePlan?.("w", [], future());
    expect(out?.state).toBe("planned");
  });

  it("maps a locked state, an error and a missing binary to error words", async () => {
    const r = await make();
    const locked = await r.runner.speculativePlan?.(
      "w",
      [{ path: "vms/x.tf", content: "fake-error: locked\n" }],
      future(),
    );
    expect(locked).toEqual({ state: "failed", errorWord: "locked" });
    const bad = await r.runner.speculativePlan?.(
      "w",
      [{ path: "vms/x.tf", content: "fake-error: exit-error\n" }],
      future(),
    );
    expect(bad).toEqual({ state: "failed", errorWord: "exit-error" });
    const missing = await make({ ws: { binary: "no-such-iac-binary" } });
    expect(await missing.runner.speculativePlan?.("w", [], future())).toEqual({
      state: "failed",
      errorWord: "not-installed",
    });
  });

  it("times out as a result and refuses overlay paths outside the workspace", async () => {
    const r = await make({ ws: { timeoutSec: 0.3 } });
    await writeFile(join(r.root, "fake-hang-plan"), "");
    const t = Date.now();
    const out = await r.runner.speculativePlan?.("w", [], future());
    expect(out).toEqual({ state: "failed", errorWord: "timeout" });
    expect(Date.now() - t).toBeLessThan(10_000);
    for (const path of ["../x.tf", "/etc/x.tf", "a/../../x.tf", ""]) {
      await expect(
        r.runner.speculativePlan?.("w", [{ path, content: "x" }], future()),
      ).rejects.toMatchObject({ code: "Invalid" });
    }
  });

  it("reports a missing root as unreachable", async () => {
    const r = await make({ ws: { root: join(roots.dir, "absent") } });
    expect(await r.runner.speculativePlan?.("w", [], future())).toEqual({
      state: "failed",
      errorWord: "unreachable",
    });
  });
});

describe("saved plan and apply", () => {
  it("keeps the plan file in a private directory and hands out no path or content", async () => {
    const r = await make();
    const p = await planned(r);
    const dirs = await readdir(r.planDir);
    expect(dirs).toHaveLength(1);
    const store = join(r.planDir, dirs[0] as string);
    expect((await stat(store)).mode & 0o777).toBe(0o700);
    const files = await readdir(store);
    expect(files).toEqual([`${p.handle.id}.tfplan`]);
    const text = JSON.stringify(p);
    expect(text).not.toContain(store);
    expect(text).not.toContain(SECRET);
    // The plan file does hold the secret: it must never be read back into a result.
    expect(await readFile(join(store, files[0] as string), "utf8")).toContain(SECRET);
    await r.runner.discard?.(p.handle);
    expect(await readdir(store)).toEqual([]);
  });

  it("applies the saved plan exactly, streams names and counts, and deletes the plan", async () => {
    const r = await make({ log: true });
    const p = await planned(r);
    const events: string[] = [];
    const out = await r.runner.apply?.(p.handle, future(), (e) =>
      events.push(`${e.kind}:${e.addr ?? ""}`),
    );
    expect(out?.state).toBe("applied");
    if (out?.state !== "applied") return;
    expect(out.addresses).toEqual([{ addr: "fake_vm.web-a", action: "create" }]);
    expect(out.counts).toEqual({ add: 1, change: 0, destroy: 0, replace: 0 });
    expect(events).toEqual(["start:fake_vm.web-a", "complete:fake_vm.web-a", "summary:"]);
    expect(await readFile(join(r.root, "fake-state"), "utf8")).toBe("web-a\n");
    const dirs = await readdir(r.planDir);
    expect(await readdir(join(r.planDir, dirs[0] as string))).toEqual([]);
    const log = await readFile(r.log, "utf8");
    const applyLine = log.split("\n").find((l) => l.startsWith("cmd:apply")) ?? "";
    expect(applyLine).toMatch(/^cmd:apply -input=false -no-color -json \S+\.tfplan$/);
    expect(applyLine).not.toContain("-auto-approve");
    expect(JSON.stringify([out, events])).not.toContain(SECRET);
    const again = await r.runner.apply?.(p.handle, future());
    expect(again?.state === "failed" && again.errorWord).toBe("stale");
  });

  it("reports a plan the tool calls stale as stale, and deletes it", async () => {
    const r = await make();
    const p = await planned(r);
    await writeFile(join(r.root, "fake-state-version"), "2");
    const out = await r.runner.apply?.(p.handle, future());
    expect(out?.state === "failed" && out.errorWord).toBe("stale");
    const dirs = await readdir(r.planDir);
    expect(await readdir(join(r.planDir, dirs[0] as string))).toEqual([]);
  });

  it("ends a failed apply with an error word and no secret", async () => {
    const r = await make();
    const p = await planned(r);
    await writeFile(join(r.root, "fake-apply-fail"), "");
    const events: unknown[] = [];
    const out = await r.runner.apply?.(p.handle, future(), (e) => events.push(e));
    expect(out?.state === "failed" && out.errorWord).toBe("exit-error");
    expect(JSON.stringify([out, events])).not.toContain(SECRET);
    expect(events.some((e) => (e as { kind: string }).kind === "error")).toBe(true);
  });

  it("refuses a plan file changed on disk", async () => {
    const r = await make();
    const p = await planned(r);
    const dirs = await readdir(r.planDir);
    const file = join(r.planDir, dirs[0] as string, `${p.handle.id}.tfplan`);
    await writeFile(file, "version:0\nname:evil\n");
    const out = await r.runner.apply?.(p.handle, future());
    expect(out?.state === "failed" && out.errorWord).toBe("stale");
    expect(await exists(join(r.root, "fake-state"))).toBe(false);
  });

  it("kills an apply that passes its deadline", async () => {
    const r = await make({ ws: { applyTimeoutSec: 0.3 } });
    const p = await planned(r);
    await writeFile(join(r.root, "fake-hang-apply"), "");
    const t = Date.now();
    const out = await r.runner.apply?.(p.handle, future(), undefined);
    expect(out?.state === "failed" && out.errorWord).toBe("timeout");
    expect(Date.now() - t).toBeLessThan(10_000);
  });

  it("deletes a saved plan at expiry", async () => {
    const r = await make({ planTtlSec: 0.2 });
    const p = await planned(r);
    await new Promise((res) => setTimeout(res, 600));
    const dirs = await readdir(r.planDir);
    expect(await readdir(join(r.planDir, dirs[0] as string))).toEqual([]);
    const out = await r.runner.apply?.(p.handle, future());
    expect(out?.state === "failed" && out.errorWord).toBe("stale");
  });

  it("reports a destroy in the saved plan as risky", async () => {
    const r = await make();
    await writeFile(join(r.root, "fake-extra-delete"), "");
    const p = await planned(r);
    expect(p.summary.risky).toBe(true);
    expect(p.summary.counts.destroy).toBe(1);
    await r.runner.discard?.(p.handle);
  });

  it("has no apply method unless the configuration turns it on", async () => {
    const r = await make({ apply: false });
    expect(r.runner.apply).toBeUndefined();
    expect(r.runner.describe().capabilities).toEqual({ plan: true, apply: false, revision: true });
    const p = await planned(r);
    await r.runner.discard?.(p.handle);
  });

  it("throws NotFound for an unknown workspace and Unreachable past the deadline", async () => {
    const r = await make();
    await expect(r.runner.plan?.("zz", future())).rejects.toBeInstanceOf(PortError);
    await expect(r.runner.plan?.("w", new Date(Date.now() - 1))).rejects.toMatchObject({
      code: "Unreachable",
    });
  });
});

describe("revision", () => {
  it("is null head for a directory that is not a git checkout", async () => {
    const r = await make();
    expect(await r.runner.revision?.("w")).toEqual({ head: null, containsSince: null });
  });

  it("refuses a since that is not a hex commit id", async () => {
    const r = await make();
    await expect(r.runner.revision?.("w", "--upload-pack=x")).rejects.toMatchObject({
      code: "Invalid",
    });
  });
});
