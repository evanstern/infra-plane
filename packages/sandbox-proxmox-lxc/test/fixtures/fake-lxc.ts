// Stateful stand-ins for the Proxmox VE API (LXC endpoints) and for the node's shell, shaped after
// the calls the sandbox adapter makes. Both record every call so tests assert the exact sequence.
// No real host data: node, template and container ids are invented.
import { PortError } from "@infra-plane/core";
import type { PveClient, PveFormValue } from "@infra-plane/hypervisor-proxmox";
import type { HostRunResult, SandboxHostRunner } from "../../src/index.js";

export const NODE = "pve-demo";
export const TEMPLATE = 9100;

export interface FxCt {
  vmid: number;
  status: "running" | "stopped";
  config: Record<string, string>;
  files: Map<string, string>;
  /** Programs by name; the answer is exit code and output. */
  programs: Record<
    string,
    (args: string[], ct: FxCt) => { exitCode: number; stdout?: string; stderr?: string } | "slow"
  >;
}

export interface Call {
  readonly method: "GET" | "POST" | "PUT" | "DELETE";
  readonly path: string;
  readonly params: Record<string, PveFormValue> | undefined;
}

export interface FakeLxcPve extends PveClient {
  readonly calls: Call[];
  readonly cts: Map<number, FxCt>;
  /** Programs a new clone gets. */
  programs: FxCt["programs"];
  /** Make the next start task fail. */
  startExit: string;
}

export const createFakeLxcPve = (seed: FxCt[] = []): FakeLxcPve => {
  const calls: Call[] = [];
  const cts = new Map(seed.map((c) => [c.vmid, c]));
  const tasks = new Map<string, string>();
  cts.set(TEMPLATE, {
    vmid: TEMPLATE,
    status: "stopped",
    config: { net0: "name=eth0,bridge=vmbr0,ip=dhcp", tags: "template", template: "1" },
    files: new Map(),
    programs: {},
  });
  const newTask = (type: string, vmid: number, exit = "OK"): string => {
    const id = `UPID:${NODE}:0000AAAA:0000BBBB:6573F000:${type}:${vmid}:infra-plane@pve!ci:`;
    tasks.set(id, exit);
    return id;
  };
  const ctFrom = (path: string): FxCt => {
    const m = /\/lxc\/(\d+)/.exec(path);
    const ct = m ? cts.get(Number(m[1])) : undefined;
    if (!ct) throw new PortError("NotFound", "Configuration file does not exist");
    return ct;
  };
  const fx: FakeLxcPve = {
    calls,
    cts,
    programs: {},
    startExit: "OK",
    async get(path, query) {
      calls.push({ method: "GET", path, params: query });
      if (path === "/cluster/resources") {
        return [...cts.values()].map((c) => ({
          type: "lxc",
          vmid: c.vmid,
          status: c.status,
          ...(c.config.tags ? { tags: c.config.tags } : {}),
        }));
      }
      const task = /\/tasks\/([^/]+)\/status$/.exec(path);
      if (task) {
        const id = decodeURIComponent(task[1] ?? "");
        return { status: "stopped", exitstatus: tasks.get(id) ?? "OK" };
      }
      const ct = ctFrom(path);
      if (path.endsWith("/config")) return { ...ct.config, digest: "d1" };
      if (path.endsWith("/status/current")) return { status: ct.status };
      throw new PortError("NotFound", `no route GET ${path}`);
    },
    async post(path, form) {
      calls.push({ method: "POST", path, params: form });
      const clone = /\/lxc\/(\d+)\/clone$/.exec(path);
      if (clone) {
        const newid = Number(form?.newid);
        if (cts.has(newid)) throw new PortError("Invalid", "CT already exists");
        const src = ctFrom(path);
        cts.set(newid, {
          vmid: newid,
          status: "stopped",
          config: { ...src.config, tags: "", template: "" },
          files: new Map(),
          programs: fx.programs,
        });
        return newTask("vzclone", newid);
      }
      const ct = ctFrom(path);
      if (path.endsWith("/config")) {
        for (const [k, v] of Object.entries(form ?? {})) {
          if (k === "delete") {
            for (const d of String(v).split(",")) delete ct.config[d];
          } else ct.config[k] = String(v);
        }
        return null;
      }
      if (path.endsWith("/status/start")) {
        ct.status = "running";
        return newTask("vzstart", ct.vmid, fx.startExit);
      }
      if (path.endsWith("/status/stop")) {
        ct.status = "stopped";
        return newTask("vzstop", ct.vmid);
      }
      if (path.endsWith("/firewall/rules")) return null;
      throw new PortError("NotFound", `no route POST ${path}`);
    },
    async put(path, form) {
      calls.push({ method: "PUT", path, params: form });
      const ct = ctFrom(path);
      if (path.endsWith("/resize")) {
        ct.config.rootfs = `local-lvm:vm-${ct.vmid}-disk-0,size=${String(form?.size)}`;
        return newTask("vzresize", ct.vmid);
      }
      if (path.endsWith("/firewall/options")) return null;
      throw new PortError("NotFound", `no route PUT ${path}`);
    },
    async delete(path, query) {
      calls.push({ method: "DELETE", path, params: query });
      const ct = ctFrom(path);
      if (ct.status === "running") throw new PortError("Conflict", "CT is running");
      cts.delete(ct.vmid);
      return newTask("vzdestroy", ct.vmid);
    },
  };
  return fx;
};

export interface FakeHost extends SandboxHostRunner {
  /** Every argv run on the node, in order. */
  readonly runs: { argv: readonly string[]; stdin: string | undefined }[];
  /** Files on the node itself (staging area). */
  readonly files: Map<string, string>;
}

const done = (r: Partial<HostRunResult>): HostRunResult => ({
  exitCode: 0,
  stdout: "",
  stderr: "",
  timedOut: false,
  truncated: false,
  ...r,
});

/** Interprets the node-side calls against the fake containers. */
export const createFakeHost = (pve: FakeLxcPve): FakeHost => {
  const runs: FakeHost["runs"] = [];
  const files = new Map<string, string>();
  const host: FakeHost = {
    runs,
    files,
    async run(argv, o) {
      runs.push({ argv, stdin: o.stdin });
      const [cmd, ...rest] = argv;
      if (cmd === "rm") {
        files.delete(rest[1] ?? "");
        return done({});
      }
      if (cmd === "base64") {
        const text = files.get(rest[0] ?? "");
        return text === undefined
          ? done({ exitCode: 1 })
          : done({ stdout: Buffer.from(text, "utf8").toString("base64") });
      }
      if (
        cmd === "/bin/sh" &&
        rest[2] === "sh" &&
        rest[0] === "-c" &&
        rest[1]?.includes("base64 -d")
      ) {
        files.set(rest[3] ?? "", Buffer.from(o.stdin ?? "", "base64").toString("utf8"));
        return done({});
      }
      if (cmd !== "pct") return done({ exitCode: 127, stderr: `${cmd}: not found` });
      const sub = rest[0];
      const ct = pve.cts.get(Number(rest[1]));
      if (!ct || ct.status !== "running") return done({ exitCode: 255, stderr: "not running" });
      if (sub === "push") {
        const src = files.get(rest[2] ?? "");
        if (src === undefined) return done({ exitCode: 1 });
        ct.files.set(rest[3] ?? "", src);
        return done({});
      }
      if (sub === "pull") {
        const f = ct.files.get(rest[2] ?? "");
        if (f === undefined) return done({ exitCode: 1 });
        files.set(rest[3] ?? "", f);
        return done({});
      }
      if (sub === "exec") {
        let inner = rest.slice(3);
        if (inner[0] === "mkdir") return done({});
        if (inner[0] === "/bin/sh") {
          // cd wrapper: sh -c <script> sh <cwd> ...
          inner = inner.slice(5);
        }
        if (inner[0] === "timeout") inner = inner.slice(4);
        if (inner[0] === "env") {
          inner = inner.slice(1);
          while (inner[0]?.includes("=")) inner = inner.slice(1);
        }
        const program = ct.programs[inner[0] ?? ""];
        if (!program) return done({ exitCode: 127, stderr: `${inner[0]}: not found` });
        const r = program(inner.slice(1), ct);
        if (r === "slow") return done({ exitCode: 124 });
        return done({ exitCode: r.exitCode, stdout: r.stdout ?? "", stderr: r.stderr ?? "" });
      }
      return done({ exitCode: 2 });
    },
  };
  return host;
};
