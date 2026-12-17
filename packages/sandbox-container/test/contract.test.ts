import { sandboxContract } from "@infra-plane/core/test/contract";
import { createContainerSandbox } from "../src/index.js";
import { createFakeCli } from "./fixtures/fake-cli.js";

for (const dialect of ["podman", "docker"] as const) {
  sandboxContract(`sandbox-container (${dialect})`, async () => {
    const cli = createFakeCli(dialect);
    return {
      port: createContainerSandbox({
        cli: dialect,
        images: cli.images,
        host: cli,
      }),
      spec: {
        image: cli.images[0] ?? "",
        cpu: 1,
        memoryMb: 512,
        diskMb: 2048,
        network: "none",
        idleSec: 600,
        labels: {},
      },
      passing: { argv: ["echo", "ok"], stdout: "ok" },
      failing: { argv: ["fail"], exitCode: 3 },
      slow: ["sleep", "60"],
      unknown: { id: "ip-000000000000", kind: "container" },
      cleanup: async () => {},
    };
  });
}
