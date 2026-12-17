import { sandboxContract } from "@infra-plane/core/test/contract";
import { createFirecrackerSandbox } from "../src/index.js";
import { createFakeHost } from "./fixtures/fake-host.js";

const kernel = "/srv/example/fc/vmlinux";
const rootfs = "/srv/example/fc/base.ext4";

for (const jailer of [true, false]) {
  sandboxContract(`sandbox-firecracker (jailer ${jailer ? "on" : "off"})`, async () => {
    const host = createFakeHost({ kernel, rootfs });
    return {
      port: createFirecrackerSandbox({
        kernel,
        rootfs,
        workdir: "/srv/example/fc/run",
        useJailer: jailer,
        ...(jailer ? { uid: 20000, gid: 20000 } : {}),
        host,
        sleep: async () => {},
      }),
      spec: {
        image: "firecracker-base",
        cpu: 1,
        memoryMb: 512,
        diskMb: 256,
        network: "none",
        idleSec: 600,
        labels: {},
      },
      passing: { argv: ["echo", "ok"], stdout: "ok" },
      failing: { argv: ["sh", "-c", "exit 3"], exitCode: 3 },
      slow: ["sleep", "60"],
      unknown: { id: "ip-000000000000", kind: "firecracker" },
      cleanup: async () => host.cleanup(),
    };
  });
}
