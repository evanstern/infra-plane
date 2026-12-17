// The local SandboxHostRunner (spec 186 D1): runs one program on the app's own host with
// `node:child_process` `spawn` and an argv list, never a shell. The program is the first element;
// stdin is text; each output stream is cut at the cap; the deadline kills the process. Used by the
// container adapter when IP_SANDBOX_CONTAINER_HOST is unset.
import { spawn } from "node:child_process";
import { type HostRunResult, PortError, type SandboxHostRunner } from "@infra-plane/core";

export const createLocalSandboxRunner = (
  o: { readonly spawnFn?: typeof spawn } = {},
): SandboxHostRunner => {
  const spawnFn = o.spawnFn ?? spawn;
  return {
    run(argv, opts): Promise<HostRunResult> {
      const [program, ...args] = argv;
      if (program === undefined || program === "") {
        return Promise.reject(new PortError("Invalid", "a command needs a program"));
      }
      return new Promise<HostRunResult>((resolve, reject) => {
        const child = spawnFn(program, args, { shell: false, stdio: ["pipe", "pipe", "pipe"] });
        const chunks: { out: Buffer[]; err: Buffer[] } = { out: [], err: [] };
        const sizes = { out: 0, err: 0 };
        let truncated = false;
        let timedOut = false;
        const take = (which: "out" | "err", b: Buffer): void => {
          const room = opts.maxOutputBytes - sizes[which];
          if (room <= 0) {
            truncated = true;
            return;
          }
          const piece = b.length > room ? b.subarray(0, room) : b;
          if (b.length > room) truncated = true;
          chunks[which].push(piece);
          sizes[which] += piece.length;
        };
        child.stdout?.on("data", (b: Buffer) => take("out", b));
        child.stderr?.on("data", (b: Buffer) => take("err", b));
        const timer = setTimeout(() => {
          timedOut = true;
          child.kill("SIGKILL");
        }, opts.timeoutSec * 1000);
        child.on("error", () => {
          clearTimeout(timer);
          reject(new PortError("Unreachable", "the container program could not be started"));
        });
        child.on("close", (code) => {
          clearTimeout(timer);
          resolve({
            exitCode: timedOut ? -1 : (code ?? -1),
            stdout: Buffer.concat(chunks.out).toString("utf8"),
            stderr: Buffer.concat(chunks.err).toString("utf8"),
            timedOut,
            truncated,
          });
        });
        child.stdin?.on("error", () => {});
        child.stdin?.end(opts.stdin ?? "");
      });
    },
  };
};
