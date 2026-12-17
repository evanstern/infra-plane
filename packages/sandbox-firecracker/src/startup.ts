// Start-up check (spec 187 D5): the host must give KVM to the configured user, both binaries must
// run, and the guest kernel and base root filesystem must exist. Every failure names the doc page.
import { isPortError, PortError, type SandboxHostRunner } from "@infra-plane/core";
import { FIRECRACKER_DOC } from "./vm-config.js";

export interface StartupInput {
  readonly host: SandboxHostRunner;
  readonly bin: string;
  readonly jailerBin: string;
  readonly useJailer: boolean;
  readonly kernel: string;
  readonly rootfs: string;
  readonly workdir: string;
}

export interface HostFacts {
  /** `1.7.0`, or the first line of `--version` when no number is found. */
  readonly version: string;
  readonly jailer: boolean;
}

const VERSION = /\bv?(\d+\.\d+\.\d+\S*)/;

const refuse = (what: string): PortError =>
  new PortError("Invalid", `${what}; see ${FIRECRACKER_DOC}`);

export const checkFirecrackerHost = async (i: StartupInput): Promise<HostFacts> => {
  const run = async (argv: readonly string[]) => {
    try {
      return await i.host.run(argv, { timeoutSec: 30, maxOutputBytes: 4096 });
    } catch (err) {
      if (isPortError(err)) throw refuse(`the sandbox host could not be reached: ${err.message}`);
      throw err;
    }
  };
  if ((await run(["test", "-r", "/dev/kvm", "-a", "-w", "/dev/kvm"])).exitCode !== 0) {
    throw refuse("/dev/kvm is missing or not readable and writable by the host user");
  }
  const fc = await run([i.bin, "--version"]);
  if (fc.exitCode !== 0) throw refuse(`${i.bin} does not run (--version failed)`);
  const first = fc.stdout.split("\n")[0]?.trim() ?? "";
  if (i.useJailer) {
    const j = await run([i.jailerBin, "--version"]);
    if (j.exitCode !== 0) throw refuse(`${i.jailerBin} does not run (--version failed)`);
  }
  if ((await run(["socat", "-V"])).exitCode !== 0) {
    throw refuse("socat is not installed on the sandbox host");
  }
  if ((await run(["test", "-r", i.kernel])).exitCode !== 0) {
    throw refuse("the guest kernel (IP_SANDBOX_FC_KERNEL) is not readable");
  }
  if ((await run(["test", "-r", i.rootfs])).exitCode !== 0) {
    throw refuse("the base root filesystem (IP_SANDBOX_FC_ROOTFS) is not readable");
  }
  if ((await run(["mkdir", "-p", i.workdir])).exitCode !== 0) {
    throw refuse("the working directory (IP_SANDBOX_FC_WORKDIR) cannot be created");
  }
  return { version: VERSION.exec(first)?.[1] ?? first, jailer: i.useJailer };
};
