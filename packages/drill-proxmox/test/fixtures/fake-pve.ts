// Stateful stand-in for the Proxmox VE API, shaped after recorded responses of the endpoints the
// drill adapter uses. It records every request, so tests assert the exact sequence. No real host
// data: node, storage and VM names are invented.
import { PortError } from "@infra-plane/core";
import type { PveClient, PveFormValue } from "@infra-plane/hypervisor-proxmox";

export interface FxVm {
  vmid: number;
  node: string;
  name: string;
  status: "running" | "stopped";
  config: Record<string, string>;
  /** Guest file system, for agent/file-read. */
  files: Record<string, string>;
  agent: boolean;
  /**
   * Programs of the guest by name, for agent/exec. The answer is a result, or "missing" for a
   * program that does not exist. `input` is what the call put on standard input (`input-data`).
   */
  programs?: Record<
    string,
    (
      args: string[],
      input: string | undefined,
    ) => { exitcode: number; out?: string; err?: string } | "missing"
  >;
}

export interface Call {
  readonly method: "GET" | "POST" | "DELETE";
  readonly path: string;
  readonly params: Record<string, PveFormValue> | undefined;
}

export const NODE = "node-a";
export const BACKUP_VOLID = "backups:backup/vzdump-qemu-9001-2026_12_01-03_00_00.vma.zst";

export interface FakePve extends PveClient {
  readonly calls: Call[];
  readonly vms: Map<number, FxVm>;
  /** What a restored VM looks like, by default two network devices. */
  restoredConfig: Record<string, string>;
  restoredFiles: Record<string, string>;
  restoredAgent: boolean;
  /** The programs a restored VM has (see FxVm.programs). */
  restoredPrograms?: FxVm["programs"];
  /** Task exit status for the next restore, "OK" by default. */
  restoreExit: string;
  /**
   * Permissions of the token, by access path ("/vms/9900", "/pool/drills"), each a list of rights.
   * Null (the default) turns the check off. When set, a call on a VM needs a grant on the VM's path
   * or on the path of its pool, and a restore needs one on the new VM's path or the named pool's.
   * Destroying a VM removes the grants on its own path, as Proxmox does; a pool's stay.
   */
  grants: Record<string, string[]> | null;
  /** The pool of each VM id. */
  readonly poolOf: Map<number, string>;
  /** Polls of the next restore task that read "running" before it ends. */
  restorePolls: number;
  /**
   * When set, a config POST answers with a task and applies the change only when the task ends,
   * after this many polls. A string other than "OK" makes the task fail and the change is dropped.
   */
  configPolls: number | null;
  configExit: string;
  /** Polls of status/current that read "stopped" after a start before "running". */
  bootPolls: number;
  /** Polls of agent/exec-status that answer "not exited" before the command has exited. */
  execPolls: number;
}

const upid = (type: string, vmid: number): string =>
  `UPID:${NODE}:0000AAAA:0000BBBB:6573F000:${type}:${vmid}:infra-plane@pve!ci:`;

export const createFakePve = (seed: FxVm[] = []): FakePve => {
  const calls: Call[] = [];
  const vms = new Map(seed.map((v) => [v.vmid, v]));
  const tasks = new Map<string, string>();
  const running = new Map<string, number>();
  const pending = new Map<string, () => void>();
  let bootLeft = 0;
  let macSeq = 0;
  let pidSeq = 4000;
  const procs = new Map<
    number,
    { result: { exitcode: number; out?: string; err?: string }; left: number }
  >();

  const vmFrom = (path: string): FxVm => {
    const m = /\/qemu\/(\d+)/.exec(path);
    const vm = m ? vms.get(Number(m[1])) : undefined;
    if (!vm) throw new PortError("NotFound", `Configuration file does not exist`);
    return vm;
  };
  const newTask = (type: string, vmid: number, exit = "OK", polls = 0): string => {
    const id = upid(type, vmid);
    tasks.set(id, exit);
    running.set(id, polls);
    return id;
  };
  const denied = (path: string): PortError =>
    new PortError("Forbidden", `hypervisor error 403: Permission check failed (${path})`);
  /** Checks the grants for a call on a VM path. */
  const authorize = (vmid: number): void => {
    if (fx.grants === null) return;
    const pool = fx.poolOf.get(vmid);
    const paths = [`/vms/${vmid}`, ...(pool === undefined ? [] : [`/pool/${pool}`])];
    if (!paths.some((p) => (fx.grants?.[p]?.length ?? 0) > 0)) throw denied(`/vms/${vmid}`);
  };

  const fx: FakePve = {
    calls,
    vms,
    restoredConfig: {
      net0: "virtio=AA:00:00:00:00:01,bridge=vmbr0,firewall=1",
      net1: "virtio=AA:00:00:00:00:02,bridge=vmbr1",
      tags: "prod",
      scsi0: "local-lvm:vm-disk-0,size=8G",
    },
    restoredFiles: { "/etc/app/app.conf": "demo content" },
    restoredAgent: true,
    restoreExit: "OK",
    grants: null,
    poolOf: new Map(),
    restorePolls: 0,
    configPolls: null,
    configExit: "OK",
    bootPolls: 0,
    execPolls: 0,

    async get(path, query) {
      calls.push({ method: "GET", path, params: query });
      if (path === "/cluster/resources") {
        return [...vms.values()].map((v) => ({
          type: "qemu",
          vmid: v.vmid,
          node: v.node,
          name: v.name,
          status: v.status,
          ...(v.config.tags ? { tags: v.config.tags } : {}),
        }));
      }
      const task = /\/tasks\/([^/]+)\/status$/.exec(path);
      if (task) {
        const id = decodeURIComponent(task[1] ?? "");
        const left = running.get(id) ?? 0;
        if (left > 0) {
          running.set(id, left - 1);
          return { status: "running" };
        }
        if ((tasks.get(id) ?? "OK") === "OK") pending.get(id)?.();
        pending.delete(id);
        return {
          status: "stopped",
          exitstatus: tasks.get(decodeURIComponent(task[1] ?? "")) ?? "OK",
        };
      }
      const vm = vmFrom(path);
      authorize(vm.vmid);
      if (path.endsWith("/config")) return { ...vm.config, digest: "d1" };
      if (path.endsWith("/status/current")) {
        if (vm.status === "running" && bootLeft > 0) {
          bootLeft--;
          return { status: "stopped" };
        }
        return { status: vm.status };
      }
      if (path.endsWith("/agent/exec-status")) {
        const proc = procs.get(Number(query?.pid));
        if (!proc) throw new PortError("Unreachable", "hypervisor error 500: no such pid");
        if (proc.left > 0) {
          proc.left--;
          return { exited: 0 };
        }
        return {
          exited: 1,
          exitcode: proc.result.exitcode,
          "out-data": proc.result.out ?? "",
          "err-data": proc.result.err ?? "",
        };
      }
      if (path.endsWith("/agent/file-read")) {
        const file = String(query?.file);
        const content = vm.files[file];
        if (!vm.agent || content === undefined) {
          throw new PortError("Unreachable", "hypervisor error 500: no such file");
        }
        return { content, truncated: 0 };
      }
      throw new PortError("NotFound", `no route GET ${path}`);
    },

    async post(path, form) {
      calls.push({ method: "POST", path, params: form });
      if (path === `/nodes/${NODE}/qemu`) {
        const vmid = Number(form?.vmid);
        if (vms.has(vmid)) throw new PortError("Invalid", "VM already exists");
        if (fx.grants !== null) {
          const pool = form?.pool === undefined ? undefined : String(form.pool);
          const path = pool === undefined ? `/vms/${vmid}` : `/pool/${pool}`;
          if ((fx.grants[path]?.length ?? 0) === 0) throw denied(path);
          if (pool !== undefined) fx.poolOf.set(vmid, pool);
        }
        const config: Record<string, string> = {};
        for (const [k, v] of Object.entries(fx.restoredConfig)) {
          // unique=1 gives every device a fresh MAC address.
          config[k] =
            form?.unique === 1
              ? v.replace(
                  /AA:00:00:00:00:\d\d/,
                  `BB:00:00:00:00:${String(++macSeq).padStart(2, "0")}`,
                )
              : v;
        }
        vms.set(vmid, {
          vmid,
          node: NODE,
          name: "restored",
          status: "stopped",
          config,
          files: { ...fx.restoredFiles },
          agent: fx.restoredAgent,
          ...(fx.restoredPrograms ? { programs: fx.restoredPrograms } : {}),
        });
        const polls = fx.restorePolls;
        return newTask("qmrestore", vmid, fx.restoreExit, polls);
      }
      const vm = vmFrom(path);
      authorize(vm.vmid);
      if (path.endsWith("/config")) {
        const apply = (): void => {
          for (const [k, v] of Object.entries(form ?? {})) vm.config[k] = String(v);
        };
        if (fx.configPolls === null) {
          apply();
          return null;
        }
        const id = newTask("qmconfig", vm.vmid, fx.configExit, fx.configPolls);
        pending.set(id, apply);
        return id;
      }
      if (path.endsWith("/status/start")) {
        vm.status = "running";
        bootLeft = fx.bootPolls;
        return newTask("qmstart", vm.vmid);
      }
      if (path.endsWith("/status/stop")) {
        vm.status = "stopped";
        return newTask("qmstop", vm.vmid);
      }
      if (path.endsWith("/agent/exec")) {
        if (vm.status !== "running" || !vm.agent) {
          throw new PortError(
            "Unreachable",
            "hypervisor error 500: QEMU guest agent is not running",
          );
        }
        const command = [...((form?.command as readonly string[] | undefined) ?? [])];
        const input = form?.["input-data"] as string | undefined;
        // The adapter wraps a request that has an environment in `sh -c ... sh <argv>`; the guest
        // reads the values from the input, so the fixture unwraps it and exports them to the program.
        let argv = command;
        const env: Record<string, string> = {};
        if (command[0] === "/bin/sh" && command[1] === "-c") {
          const names = [...(command[2] ?? "").matchAll(/export ([A-Za-z_][A-Za-z0-9_]*)=/g)].map(
            (m) => m[1] ?? "",
          );
          const values = (input ?? "").split("\n");
          names.forEach((n, i) => {
            env[n] = values[i] ?? "";
          });
          argv = command.slice(4);
        }
        if (argv[0] === "runuser") argv = argv.slice(4);
        const program = vm.programs?.[argv[0] ?? ""];
        if (!program) {
          throw new PortError(
            "Unreachable",
            `hypervisor error 500: Failed to execute child process "${argv[0]}" (No such file or directory)`,
          );
        }
        const result = program(
          argv.slice(1),
          Object.keys(env).length ? JSON.stringify(env) : undefined,
        );
        if (result === "missing") {
          throw new PortError(
            "Unreachable",
            `hypervisor error 500: Failed to execute child process "${argv[0]}" (No such file or directory)`,
          );
        }
        const pid = ++pidSeq;
        procs.set(pid, { result, left: fx.execPolls });
        return { pid };
      }
      if (path.endsWith("/agent/ping")) {
        if (vm.status !== "running" || !vm.agent) {
          throw new PortError(
            "Unreachable",
            "hypervisor error 500: QEMU guest agent is not running",
          );
        }
        return null;
      }
      throw new PortError("NotFound", `no route POST ${path}`);
    },

    async put(path) {
      throw new PortError("Invalid", `PUT ${path} is not used by the drill adapter`);
    },
    async delete(path, query) {
      calls.push({ method: "DELETE", path, params: query });
      const vm = vmFrom(path);
      authorize(vm.vmid);
      if (vm.status === "running") throw new PortError("Conflict", "VM is running");
      vms.delete(vm.vmid);
      fx.poolOf.delete(vm.vmid);
      if (fx.grants !== null) delete fx.grants[`/vms/${vm.vmid}`];
      return newTask("qmdestroy", vm.vmid);
    },
  };
  return fx;
};

/** A VM that is not a drill VM, for pool-conflict and refusal tests. */
export const ordinaryVm = (vmid: number): FxVm => ({
  vmid,
  node: NODE,
  name: `ordinary-${vmid}`,
  status: "running",
  config: { net0: "virtio=CC:00:00:00:00:01,bridge=vmbr0", tags: "prod" },
  files: {},
  agent: true,
});

/** "METHOD /path" lines, for comparing the request sequence. */
export const sequence = (calls: readonly Call[]): string[] =>
  calls.map((c) => `${c.method} ${c.path}`);
