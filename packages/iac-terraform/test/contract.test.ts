import { iacRunnerContract } from "@infra-plane/core/test/contract";
import { createTerraformRunner } from "../src/index.js";
import { envSource, makeRoots, SECRET } from "./support.js";

for (const binary of ["terraform", "tofu"] as const) {
  iacRunnerContract(`iac-terraform (${binary})`, async () => {
    const roots = await makeRoots();
    const common = { binary, env: ["FAKE_SECRET"] } as const;
    const build = async () =>
      createTerraformRunner({
        id: "tf-example",
        envSource: envSource({ FAKE_BIN: binary }),
        workspaces: [
          { id: "network", root: await roots.root("network", "sync"), ...common },
          { id: "compute", root: await roots.root("compute", "drift"), ...common },
          { id: "broken", root: await roots.root("broken", "fail"), ...common },
        ],
      });
    const runner = await build();
    return {
      runner,
      expected: {
        id: "tf-example",
        kind: "terraform",
        workspaces: ["network", "compute", "broken"],
      },
      inSync: "network",
      drifted: { workspace: "compute", addrs: ["example_vm.web", "example_vm.db"] },
      failing: () => ({ runner, workspace: "broken", errorWord: "exit-error" as const }),
      neverContains: [SECRET],
      cleanup: roots.cleanup,
    };
  });
}
