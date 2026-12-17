// A scripted stand-in for the sandbox host (spec 187 D6): the runner the adapter is given. It
// understands only the argv shapes the adapter sends, keeps files and "VMs" in memory, records
// every call, and answers guest requests by running the real `guest/ip-agent.sh handle` (with the
// test hooks that point it at a temporary directory), so the protocol is exercised end to end.
// No KVM, firecracker or network is involved.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import type { HostRunResult, SandboxHostRunner } from "@infra-plane/core";

const AGENT = fileURLToPath(new URL("../../guest/ip-agent.sh", import.meta.url));

export interface FxVm {
  pid: number;
  config: unknown;
  uds: string;
  running: boolean;
  /** Probes that fail before the agent answers. */
  bootPings: number;
  /** The agent never answers (the socat call times out). */
  hang: boolean;
  /** TERM is ignored; only KILL stops it. */
  ignoreTerm: boolean;
  agentRoot: string;
  agentTmp: string;
}

export interface FakeHost extends SandboxHostRunner {
  readonly files: Map<string, string>;
  readonly dirs: Set<string>;
  readonly vms: Map<number, FxVm>;
  readonly calls: string[][];
  /** The stdin of every socat call (request included). */
  readonly requests: string[];
  /**
   * Bulk guest files, by guest path. A PUT above BULK_MIN bytes lands here, and a GET for a path
   * held here is answered from it (cut at the agent's cap + 1, as `head -c` does), both without
   * running the shell agent: round-tripping a MiB through sh + base64 is slow on small CI runners.
   * Small files still go through the real agent, so the protocol stays exercised end to end.
   */
  readonly bulk: Map<string, Uint8Array>;
  kvm: boolean;
  socat: boolean;
  /** Program versions; a program missing here does not run. */
  versions: Record<string, string>;
  /** Boot probes that fail before the agent is ready, for the next VM. */
  nextBootPings: number;
  nextHang: boolean;
  nextIgnoreTerm: boolean;
  cleanup(): void;
}

const BULK_MIN = 64 * 1024;
const AGENT_FILE_CAP = 1048576;
const unb64 = (v: string): Buffer => Buffer.from(v, "base64");

const ok = (r: Partial<HostRunResult> = {}): HostRunResult => ({
  exitCode: 0,
  stdout: "",
  stderr: "",
  timedOut: false,
  truncated: false,
  ...r,
});
const fail = (stderr = "", exitCode = 1): HostRunResult => ok({ exitCode, stderr });

export const createFakeHost = (o: { kernel: string; rootfs: string }): FakeHost => {
  let pids = 1000;
  const temps: string[] = [];
  const fake: FakeHost = {
    files: new Map([
      [o.kernel, "kernel"],
      [o.rootfs, "rootfs"],
    ]),
    dirs: new Set(),
    vms: new Map(),
    calls: [],
    requests: [],
    bulk: new Map(),
    kvm: true,
    socat: true,
    versions: { firecracker: "Firecracker v1.7.0", jailer: "Jailer v1.7.0" },
    nextBootPings: 0,
    nextHang: false,
    nextIgnoreTerm: false,
    cleanup: () => {
      for (const t of temps) rmSync(t, { recursive: true, force: true });
    },
    async run(argv, opts): Promise<HostRunResult> {
      fake.calls.push([...argv]);
      const [prog = "", ...a] = argv;
      const base = prog.slice(prog.lastIndexOf("/") + 1);
      if (a[0] === "--version" && base in fake.versions) {
        return ok({ stdout: `${fake.versions[base]}\n` });
      }
      switch (prog) {
        case "test":
          return test(a);
        case "mkdir":
          fake.dirs.add(a[a.length - 1] ?? "");
          return ok();
        case "sh":
          return shell(a, opts.stdin ?? "");
        case "cp": {
          const [, src = "", dst = ""] = a;
          const v = fake.files.get(src);
          if (v === undefined) return fail("no such file");
          fake.files.set(dst, v);
          return ok();
        }
        case "truncate":
          fake.files.set(a[2] ?? "", `scratch ${a[1]}`);
          return ok();
        case "mkfs.ext4":
          return fake.files.has(a[1] ?? "") ? ok() : fail("no such file");
        case "chown":
          return ok();
        case "cat": {
          const v = fake.files.get(a[0] ?? "");
          return v === undefined ? fail("no such file") : ok({ stdout: v });
        }
        case "kill":
          return kill(a);
        case "rm": {
          const dir = a[a.length - 1] ?? "";
          for (const k of [...fake.files.keys()]) if (k.startsWith(`${dir}/`)) fake.files.delete(k);
          for (const d of [...fake.dirs])
            if (d === dir || d.startsWith(`${dir}/`)) fake.dirs.delete(d);
          for (const [pid, vm] of fake.vms) {
            if (vm.uds.startsWith(`${dir}/`)) {
              rmSync(vm.agentRoot, { recursive: true, force: true });
              vm.running = false;
              fake.vms.delete(pid);
            }
          }
          return ok();
        }
        case "find": {
          const root = a[0] ?? "";
          const hits = [...fake.files.keys()].filter(
            (k) =>
              k.startsWith(`${root}/`) &&
              k.endsWith("/infra-plane-sandbox") &&
              k.split("/").length === root.split("/").length + 2,
          );
          return ok({ stdout: hits.join("\n") });
        }
        case "socat":
          return a[0] === "-V"
            ? fake.socat
              ? ok({ stdout: "socat version 1.7\n" })
              : fail("", 127)
            : tunnel(a, opts);
        default:
          if (base === "jailer") return jailer(a);
          return fail(`unknown program ${prog}`, 127);
      }
    },
  };

  const test = (a: string[]): HostRunResult => {
    if (a.includes("/dev/kvm")) return fake.kvm ? ok() : fail();
    const path = a[1] ?? "";
    return fake.files.has(path) || fake.dirs.has(path) ? ok() : fail();
  };

  const shell = (a: string[], stdin: string): HostRunResult => {
    const script = a[1] ?? "";
    if (script === 'cat > "$1"') {
      fake.files.set(a[3] ?? "", stdin);
      return ok();
    }
    if (script.startsWith("nohup")) {
      const [, , cfgFlag, cfg = ""] = a.slice(3);
      if (cfgFlag !== "--config-file") return fail("bad args");
      return ok({ stdout: `${start(cfg).pid}\n` });
    }
    return fail("unknown script", 127);
  };

  const start = (configPath: string, rootOverride?: string): FxVm => {
    const text = fake.files.get(configPath) ?? "{}";
    const config = JSON.parse(text) as { vsock: { uds_path: string } };
    const agentRoot = mkdtempSync(`${tmpdir()}/ipfc-`);
    temps.push(agentRoot);
    mkdirSync(`${agentRoot}/work`);
    mkdirSync(`${agentRoot}/tmp`);
    const root = rootOverride ?? configPath.slice(0, configPath.lastIndexOf("/"));
    const vm: FxVm = {
      pid: ++pids,
      config,
      uds: `${root}/v.sock`,
      running: true,
      bootPings: fake.nextBootPings,
      hang: fake.nextHang,
      ignoreTerm: fake.nextIgnoreTerm,
      agentRoot,
      agentTmp: `${agentRoot}/tmp`,
    };
    fake.nextBootPings = 0;
    fake.nextHang = false;
    fake.nextIgnoreTerm = false;
    fake.vms.set(vm.pid, vm);
    return vm;
  };

  const jailer = (a: string[]): HostRunResult => {
    const flag = (n: string): string => a[a.indexOf(n) + 1] ?? "";
    const exec = flag("--exec-file");
    const root = `${flag("--chroot-base-dir")}/${exec.slice(exec.lastIndexOf("/") + 1)}/${flag("--id")}/root`;
    const rest = a.slice(a.indexOf("--") + 1);
    if (a.indexOf("--") < 0 || rest[2] !== "/config.json") return fail("bad args");
    const vm = start(`${root}/config.json`, root);
    fake.files.set(`${root}/${exec.slice(exec.lastIndexOf("/") + 1)}.pid`, `${vm.pid}\n`);
    return ok();
  };

  const kill = (a: string[]): HostRunResult => {
    const [sig = "", pidText = ""] = a;
    const vm = fake.vms.get(Number(pidText));
    if (sig === "-0") return vm?.running ? ok() : fail();
    if (!vm) return fail("no such process");
    if (sig === "-KILL" || (sig === "-TERM" && !vm.ignoreTerm)) vm.running = false;
    return ok();
  };

  const tunnel = (a: string[], opts: { stdin?: string; maxOutputBytes: number }): HostRunResult => {
    const addr = a[a.length - 1] ?? "";
    const uds = addr.replace("UNIX-CONNECT:", "");
    const vm = [...fake.vms.values()].find((v) => v.uds === uds && v.running);
    const stdin = opts.stdin ?? "";
    fake.requests.push(stdin);
    if (!vm) return fail("connect failed");
    if (vm.hang) return ok({ exitCode: -1, timedOut: true });
    if (vm.bootPings > 0) {
      vm.bootPings -= 1;
      return fail("connection refused");
    }
    if (!stdin.startsWith("CONNECT 5000\n")) return ok({ stdout: "" });
    const request = stdin.slice("CONNECT 5000\n".length);
    const bulky = bulkReply(request);
    if (bulky !== null) return ok({ stdout: `OK 1073741824\n${bulky}` });
    const r = spawnSync("sh", [AGENT, "handle"], {
      input: request,
      env: { ...process.env, IP_AGENT_ROOT: vm.agentRoot, IP_AGENT_TMP: vm.agentTmp },
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
      timeout: 30_000,
    });
    const text = `OK 1073741824\n${r.stdout}`;
    return text.length > opts.maxOutputBytes
      ? ok({ stdout: text.slice(0, opts.maxOutputBytes), truncated: true })
      : ok({ stdout: text });
  };

  /** The agent's reply for a bulk PUT/GET, or null when the real agent should answer. */
  const bulkReply = (request: string): string | null => {
    const [verb = "", pathB64 = "", mode = "", data = ""] = request.trimEnd().split(" ");
    const path = unb64(pathB64).toString("utf8");
    if (verb === "PUT" && mode !== "" && data.length > (BULK_MIN * 4) / 3) {
      fake.bulk.set(path, unb64(data));
      return "OK\n";
    }
    const held = verb === "GET" ? fake.bulk.get(path) : undefined;
    if (held === undefined) return null;
    return `FILE ${Buffer.from(held.subarray(0, AGENT_FILE_CAP + 1)).toString("base64")}\n`;
  };

  return fake;
};
