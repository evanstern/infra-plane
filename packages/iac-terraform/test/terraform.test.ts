import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { PortError } from "@infra-plane/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createTerraformRunner,
  TERRAFORM_PLAN_FLAGS,
  type TerraformWorkspaceConfig,
  terraformArgv,
} from "../src/index.js";
import { envSource, future, makeRoots, type Roots, SECRET } from "./support.js";

let roots: Roots;
beforeAll(async () => {
  roots = await makeRoots();
});
afterAll(async () => {
  await roots.cleanup();
});

const one = async (
  mode: string,
  extra: Partial<TerraformWorkspaceConfig> = {},
  source = envSource(),
) => {
  const root = await roots.root(`w-${mode}-${Math.random().toString(36).slice(2, 8)}`, mode);
  const runner = createTerraformRunner({
    id: "tf",
    envSource: source,
    workspaces: [{ id: "w", root, env: ["FAKE_SECRET"], ...extra }],
  });
  return { runner, root };
};

describe("terraformArgv", () => {
  it("is the fixed refresh-only plan with var files appended, and never an apply", () => {
    const argv = terraformArgv({ id: "w", root: "/x", binary: "tofu", varFiles: ["a.tfvars"] });
    expect(argv).toEqual([
      "tofu",
      "plan",
      "-input=false",
      "-no-color",
      "-lock=false",
      "-refresh-only",
      "-detailed-exitcode",
      "-json",
      "-var-file=a.tfvars",
    ]);
    expect([...TERRAFORM_PLAN_FLAGS]).toContain("-refresh-only");
    expect(argv).not.toContain("apply");
  });
});

describe("iac-terraform", () => {
  it("runs the fixed argument vector in the workspace, with only the allowlisted env", async () => {
    const log = join(roots.dir, "argv.log");
    const { runner, root } = await one(
      "argv",
      { varFiles: ["prod.tfvars"], binary: "tofu", env: ["FAKE_LOG"] },
      envSource({ FAKE_LOG: log }),
    );
    const f = await runner.checkDrift("w", future());
    expect(f.state).toBe("in-sync");
    const text = await readFile(log, "utf8");
    expect(text).toContain("arg:plan\n");
    expect(text).toContain("arg:-refresh-only\n");
    expect(text).toContain("arg:-detailed-exitcode\n");
    expect(text).toContain("arg:-json\n");
    expect(text).toContain("arg:-lock=false\n");
    expect(text).toContain("arg:-input=false\n");
    expect(text).toContain("arg:-no-color\n");
    expect(text).toContain("arg:-var-file=prod.tfvars\n");
    expect(text).not.toContain("arg:apply");
    expect(text).toContain("other:absent");
    expect(text).toMatch(new RegExp(`cwd:.*${root.split("/").pop()}`));
    expect(text).toContain("bin:tofu");
  });

  it("names drifted resources and changed attributes, with no values", async () => {
    const { runner } = await one("drift");
    const f = await runner.checkDrift("w", future());
    expect(f.state).toBe("drifted");
    expect(f.detailsUnavailable).toBe(false);
    const web = f.resources.find((r) => r.addr === "example_vm.web");
    expect(web).toEqual({
      addr: "example_vm.web",
      action: "update",
      attributes: ["memory"],
      sensitive: false,
    });
    expect(f.resources.find((r) => r.addr === "example_vm.db")?.action).toBe("delete");
    const text = JSON.stringify(f);
    expect(text).not.toContain(SECRET);
    expect(text).not.toContain("2048");
    expect(text).not.toContain("4096");
  });

  it("names an attribute marked sensitive as (sensitive)", async () => {
    const { runner } = await one("sensitive");
    const f = await runner.checkDrift("w", future());
    expect(f.resources).toEqual([
      {
        addr: "example_db.main",
        action: "update",
        attributes: ["(sensitive)", "size"],
        sensitive: true,
      },
    ]);
    expect(JSON.stringify(f)).not.toContain(SECRET);
  });

  it("reports exit 2 with no drift lines as drifted with details unavailable", async () => {
    const { runner } = await one("bare");
    const f = await runner.checkDrift("w", future());
    expect(f.state).toBe("drifted");
    expect(f.resources).toEqual([]);
    expect(f.detailsUnavailable).toBe(true);
  });

  it("maps exit 1 to exit-error and unreadable output to unparseable", async () => {
    expect((await (await one("fail")).runner.checkDrift("w", future())).errorWord).toBe(
      "exit-error",
    );
    const g = await (await one("garbage")).runner.checkDrift("w", future());
    expect([g.state, g.errorWord]).toEqual(["failed", "unparseable"]);
    expect(JSON.stringify(g)).not.toContain(SECRET);
  });

  it("fails as timeout when the workspace deadline passes mid-run", async () => {
    const { runner } = await one("hang", { timeoutSec: 0.3 });
    const t = Date.now();
    const f = await runner.checkDrift("w", future());
    expect([f.state, f.errorWord]).toEqual(["failed", "timeout"]);
    expect(Date.now() - t).toBeLessThan(10_000);
  });

  it("fails as timeout when the caller's deadline passes first", async () => {
    const { runner } = await one("hang");
    const f = await runner.checkDrift("w", future(300));
    expect(f.errorWord).toBe("timeout");
  });

  it("fails as not-installed when the binary is missing, and as unreachable for a missing root", async () => {
    const { runner } = await one("sync", { binary: "no-such-iac-binary" });
    expect((await runner.checkDrift("w", future())).errorWord).toBe("not-installed");
    const missing = createTerraformRunner({
      id: "tf",
      envSource: envSource(),
      workspaces: [{ id: "w", root: join(roots.dir, "absent") }],
    });
    expect((await missing.checkDrift("w", future())).errorWord).toBe("unreachable");
  });

  it("refuses an unusable config at construction", () => {
    const mk = (w: Partial<TerraformWorkspaceConfig>[]) => () =>
      createTerraformRunner({
        id: "tf",
        workspaces: w.map((x) => ({ id: "w", root: "/x", ...x })),
      });
    expect(mk([{ binary: "-chdir=/x" }])).toThrow(PortError);
    expect(mk([{ binary: "a b" }])).toThrow(PortError);
    expect(mk([{ timeoutSec: 0 }])).toThrow(PortError);
    expect(mk([{}, {}])).toThrow(PortError);
    expect(mk([{ root: "" }])).toThrow(PortError);
  });
});
