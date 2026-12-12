// A simulated remote host for the injected spawn function. It reads the ssh arguments the adapter
// built, answers the probe and remount commands from a table, and records every call. It never
// opens a connection, starts a process or reads a key.
export interface SimMount {
  readonly source: string;
  readonly fstype: string;
  readonly options: string;
  /** `stat -f` exit code: 0 answers, 124 is the `timeout` kill, anything else is an error. */
  statRc: number;
  readonly latencyMs?: number;
}

export interface SimHost {
  readonly mounts: Map<string, SimMount>;
  /** ssh itself fails to connect (exit 255). */
  down?: boolean;
  /** ssh answers with this stderr and exit 255 (for example a refused key). */
  sshError?: string;
  /** Remount: exit code of the sudo script. Default 0. */
  remountRc?: number;
  remountStderr?: string;
  /** The command output is not findmnt's. */
  garbage?: boolean;
  /** The remount heals the mount (statRc 0). Default true. */
  heals?: boolean;
}

export interface SpawnCall {
  readonly file: string;
  readonly args: readonly string[];
  readonly timeoutMs: number;
}

export interface SpawnResult {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

export const createSim = (hosts: Record<string, SimHost>) => {
  const calls: SpawnCall[] = [];
  const spawn = async (
    file: string,
    args: readonly string[],
    opts: { timeoutMs: number },
  ): Promise<SpawnResult> => {
    calls.push({ file, args: [...args], timeoutMs: opts.timeoutMs });
    const target = args[args.length - 2] ?? "";
    const command = args[args.length - 1] ?? "";
    const host = hosts[target.split("@").pop() ?? ""];
    if (!host || host.down)
      return { code: 255, stdout: "", stderr: "ssh: connect to host failed", timedOut: false };
    if (host.sshError) return { code: 255, stdout: "", stderr: host.sshError, timedOut: false };
    const remount = /^sudo -n \S+ '([^']+)'$/.exec(command);
    if (remount) {
      const mp = remount[1] ?? "";
      const rc = host.remountRc ?? 0;
      if (rc === 0 && (host.heals ?? true)) {
        const m = host.mounts.get(mp);
        if (m) m.statRc = 0;
      }
      return { code: rc, stdout: "", stderr: host.remountStderr ?? "", timedOut: false };
    }
    if (!command.startsWith("findmnt -J"))
      return { code: 127, stdout: "", stderr: "", timedOut: false };
    if (host.garbage) return { code: 0, stdout: "not json\n", stderr: "", timedOut: false };
    const filesystems = [...host.mounts.entries()].map(([target, m]) => ({
      target,
      source: m.source,
      fstype: m.fstype,
      options: m.options,
    }));
    let out = `${JSON.stringify({ filesystems })}\n`;
    for (const stat of command.matchAll(/stat -f -c %T '([^']+)'/g)) {
      const mp = stat[1] ?? "";
      const m = host.mounts.get(mp);
      out += `@@STAT ${mp} ${m ? m.statRc : 1} ${m?.latencyMs ?? 4}\n`;
    }
    return { code: 0, stdout: out, stderr: "", timedOut: false };
  };
  return { spawn, calls };
};

export const nfs = (over: Partial<SimMount> = {}): SimMount => ({
  source: "nas.example.internal:/volume1/share",
  fstype: "nfs4",
  options: "rw,relatime,vers=4.1",
  statRc: 0,
  ...over,
});
