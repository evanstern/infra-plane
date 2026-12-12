import { execFileSync } from "node:child_process";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { iacRunnerContract } from "@infra-plane/core/test/contract";
import { createTerraformRunner } from "../src/index.js";
import { envSource, makeRoots, SECRET } from "./support.js";

const git = (cwd: string, ...args: string[]): void => {
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", ...args], {
    cwd,
    stdio: "ignore",
  });
};

for (const binary of ["terraform", "tofu"] as const) {
  iacRunnerContract(`iac-terraform (${binary})`, async () => {
    const roots = await makeRoots();
    const common = { binary, env: ["FAKE_SECRET"] } as const;
    const provision = await roots.root("provision", "provision");
    git(provision, "init", "-q");
    await writeFile(join(provision, "README"), "placeholder\n");
    git(provision, "add", "README");
    git(provision, "commit", "-q", "-m", "first");
    const build = async () =>
      createTerraformRunner({
        id: "tf-example",
        envSource: envSource({ FAKE_BIN: binary }),
        apply: true,
        workspaces: [
          { id: "network", root: await roots.root("network", "sync"), ...common },
          { id: "compute", root: await roots.root("compute", "drift"), ...common },
          { id: "broken", root: await roots.root("broken", "fail"), ...common },
          { id: "provision", root: provision, ...common },
        ],
      });
    const runner = await build();
    return {
      runner,
      expected: {
        id: "tf-example",
        kind: "terraform",
        workspaces: ["network", "compute", "broken", "provision"],
      },
      inSync: "network",
      drifted: { workspace: "compute", addrs: ["example_vm.web", "example_vm.db"] },
      failing: () => ({ runner, workspace: "broken", errorWord: "exit-error" as const }),
      neverContains: [SECRET],
      write: {
        async arm() {
          await rm(join(provision, "vms"), { recursive: true, force: true });
          await rm(join(provision, "fake-state"), { force: true });
          await mkdir(join(provision, "vms"), { recursive: true });
          await writeFile(join(provision, "vms", "web-a.tf"), "resource placeholder\n");
        },
        workspace: "provision",
        pendingAddrs: ["fake_vm.web-a"],
        overlay: [{ path: "vms/db-b.tf", content: "resource placeholder\n" }],
        overlayAddrs: ["fake_vm.db-b"],
        failingOverlay: {
          overlay: [{ path: "vms/bad.tf", content: "fake-error: locked\n" }],
          errorWord: "locked",
        },
      },
      cleanup: roots.cleanup,
    };
  });
}

// Without `apply: true` the runner plans and reports revisions but has no apply method.
iacRunnerContract("iac-terraform (plan only)", async () => {
  const roots = await makeRoots();
  const runner = createTerraformRunner({
    id: "tf-plan",
    envSource: envSource(),
    workspaces: [
      { id: "network", root: await roots.root("network", "sync"), env: ["FAKE_SECRET"] },
      { id: "compute", root: await roots.root("compute", "drift"), env: ["FAKE_SECRET"] },
    ],
  });
  return {
    runner,
    expected: { id: "tf-plan", kind: "terraform", workspaces: ["network", "compute"] },
    inSync: "network",
    drifted: { workspace: "compute", addrs: ["example_vm.web", "example_vm.db"] },
    cleanup: roots.cleanup,
  };
});
