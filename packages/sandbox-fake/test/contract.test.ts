import { sandboxContract } from "@infra-plane/core/test/contract";
import { createFakeSandbox } from "../src/index.js";

const spec = {
  image: "check-tools",
  cpu: 1,
  memoryMb: 512,
  diskMb: 2048,
  network: "none" as const,
  idleSec: 600,
  labels: { purpose: "contract" },
};

sandboxContract("sandbox-fake", async () => ({
  port: createFakeSandbox({
    handlers: {
      echo: ({ argv }) => ({ exitCode: 0, stdout: argv.slice(1).join(" ") }),
      fail: () => ({ exitCode: 3, stderr: "nope" }),
      sleep: () => ({ timeout: true }),
    },
  }),
  spec,
  passing: { argv: ["echo", "ok"], stdout: "ok" },
  failing: { argv: ["fail"], exitCode: 3 },
  slow: ["sleep", "60"],
  unknown: { id: "nope", kind: "fake" },
  cleanup: async () => {},
}));
