// The SandboxHostRunner of the Proxmox LXC adapter (spec 181 D3) over host access: one program on
// the node, as a list, as the host's drill account, through the same SSH exec the archive drill
// adapter uses. Each argv element is single-quoted for the remote shell, so no element can add a
// word or a command; the adapter never composes a string. The account's key is read at the moment
// of use and never appears in a command or an error.
import { readFileSync } from "node:fs";
import {
  type HostAccessService,
  type HostRunResult,
  isHostFactsError,
  PortError,
  type SandboxHostRunner,
} from "@infra-plane/core";
import {
  checkHostKey,
  type ExecRequest,
  KeyUnavailable,
  loadKnownHosts,
  resolveIdentity,
  resolvePrivateKey,
  type SshExec,
  ssh2Exec,
} from "@infra-plane/host-ssh";
import { knownOf } from "./host-wiring.js";

export const shellQuote = (s: string): string => `'${s.replaceAll("'", `'\\''`)}'`;

export const createSandboxHostRunner = (o: {
  readonly host: string;
  readonly hostAccess: HostAccessService;
  readonly exec?: SshExec;
  readonly readFile?: (path: string) => string;
  readonly clock?: () => Date;
  /** The doc page error messages point to; default the Proxmox LXC page. */
  readonly doc?: string;
}): SandboxHostRunner => {
  const exec = o.exec ?? ssh2Exec;
  const readFile = o.readFile ?? ((p: string) => readFileSync(p, "utf8"));
  const clock = o.clock ?? (() => new Date());
  return {
    async run(argv, opts): Promise<HostRunResult> {
      const t = (await o.hostAccess.targets()).find((x) => x.entity === o.host);
      if (!t?.drill) {
        throw new PortError(
          "Forbidden",
          `host ${o.host} has no drill account in host access; see ${o.doc ?? "docs/sandbox/proxmox-lxc.md"}`,
        );
      }
      let known: ReturnType<typeof loadKnownHosts>;
      try {
        known = loadKnownHosts(knownOf(t), readFile);
      } catch {
        throw new PortError("Forbidden", `the known-hosts entries of ${o.host} cannot be read`);
      }
      const { drill } = t;
      let privateKey: string;
      try {
        privateKey = await resolvePrivateKey(() =>
          resolveIdentity(o.hostAccess.readKey(drill.keyRef)),
        );
      } catch (err) {
        throw new PortError(
          "Forbidden",
          err instanceof KeyUnavailable ? err.message : "the account's credential cannot be read",
        );
      }
      const req: ExecRequest = {
        address: t.address,
        port: t.port,
        user: drill.user,
        privateKey,
        command: argv.map(shellQuote).join(" "),
        stdin: opts.stdin ?? null,
        deadline: new Date(clock().getTime() + opts.timeoutSec * 1000),
        checkHostKey: (key) => checkHostKey(known, t.address, t.port, key),
        capOutputBytes: opts.maxOutputBytes,
      };
      try {
        const r = await exec(req);
        return {
          exitCode: r.code ?? -1,
          stdout: r.stdout,
          stderr: r.stderr,
          timedOut: false,
          truncated: r.truncated === true,
        };
      } catch (err) {
        if (isHostFactsError(err)) {
          if (err.word === "timeout") {
            return { exitCode: -1, stdout: "", stderr: "", timedOut: true, truncated: false };
          }
          const forbidden = err.word === "unauthorized" || err.word === "host-key-mismatch";
          throw new PortError(
            forbidden ? "Forbidden" : "Unreachable",
            `the sandbox host ${o.host}: ${err.word}`,
          );
        }
        throw new PortError("Unreachable", `the sandbox host ${o.host} could not be reached`);
      }
    },
  };
};
