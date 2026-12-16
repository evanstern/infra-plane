// Proxmox VE restore-drill adapter (ADR-0040, spec 049). It reuses the hypervisor adapter's
// client. Safety rules, enforced on every operation:
//  - an id outside the configured range is refused (PortError Forbidden);
//  - `start` and `teardown` also refuse a VM that does not carry the drill marker tag;
//  - `start` refuses a VM with any network device whose link is not down;
//  - a restore never starts the VM, and it assigns fresh MAC addresses;
//  - a restored VM with PCI or USB passthrough (other than spice) is destroyed, and `start`
//    refuses one (spec 080 D3);
//  - with a resource pool the restore joins it, so the pool's rights apply (spec 080 D1); with a
//    memory limit a bigger VM is cut down to it before the start (spec 080 D2).
import { createHash } from "node:crypto";
import {
  DRILL_CHECK_KINDS,
  DRILL_MARKER_TAG,
  type DrillBackup,
  type DrillCapabilities,
  type DrillCheck,
  type DrillCheckResult,
  type DrillExecFn,
  type DrillExecRequest,
  type DrillExecResult,
  type DrillPrepareOptions,
  type DrillSecrets,
  type DrillTarget,
  type DrillTargetPort,
  drillMarkerDescription,
  isPortError,
  PortError,
  runExecCheck,
} from "@infra-plane/core";
import { type PveClient, pveTaskStatus } from "@infra-plane/hypervisor-proxmox";

export interface VmidRange {
  readonly from: number;
  readonly to: number;
}

export interface ProxmoxDrillTargetOptions {
  readonly client: PveClient;
  /** The node the throwaway VMs live on. */
  readonly node: string;
  /** The storage the restored disks go to. */
  readonly storage: string;
  /** The VM ids the adapter may use and touch; both ends included. */
  readonly range: VmidRange;
  /** Pause between polls. Default 1000 ms. */
  readonly pollMs?: number;
  /** Budget for one PVE task (a restore can be long). Default 30 minutes. */
  readonly taskTimeoutMs?: number;
  /** Pause between attempts of an in-guest check. Default 2000 ms. */
  readonly retryPauseMs?: number;
  /** A resource pool the restored VM joins (spec 080 D1). Unset: no pool. */
  readonly pool?: string;
  /** Upper bound of a restored VM's memory, in MiB (spec 080 D2). Unset: no change. */
  readonly memoryMib?: number;
  /** Budget for the restore task only (spec 080 D4). Default 120 minutes. */
  readonly restoreTimeoutMs?: number;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly now?: () => number;
}

export interface ProxmoxDrillTarget extends DrillTargetPort {
  /**
   * Ids in the range held by VMs that do not carry the drill marker. The server refuses to start
   * when this is not empty (spec 049 D3).
   */
  findPoolConflicts(): Promise<number[]>;
}

const CAPABILITIES: DrillCapabilities = {
  sources: ["hypervisor-vm"],
  checks: DRILL_CHECK_KINDS,
  exec: true,
};

const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * The guest-agent command list for one request (spec 067 D1, D4). The agent's exec call has no
 * environment parameter, so a request with an environment runs through `sh`, which reads each
 * value from standard input (the call's `input-data`), exports it and `exec`s the real command.
 * The value is never in the argv, and the argv stays a list; `runAs` goes through `runuser`.
 */
export const execCommandOf = (req: DrillExecRequest): { command: string[]; inputData?: string } => {
  const inner =
    req.runAs === undefined ? [...req.argv] : ["runuser", "-u", req.runAs, "--", ...req.argv];
  const names = Object.keys(req.env);
  if (names.length === 0) return { command: inner };
  for (const n of names) {
    if (!ENV_NAME.test(n))
      throw new PortError("Invalid", "an environment variable name is not valid");
    if (/[\r\n]/.test(req.env[n] ?? "")) {
      throw new PortError("Invalid", `the value of ${n} cannot be passed: it holds a line break`);
    }
  }
  const reads = names.map((n, i) => `IFS= read -r v${i} && export ${n}="$v${i}"`).join(" && ");
  return {
    command: ["/bin/sh", "-c", `${reads} && exec "$@"`, "sh", ...inner],
    inputData: `${names.map((n) => req.env[n]).join("\n")}\n`,
  };
};

const NO_AGENT = /guest agent is not running|not running|timeout|timed out|unreachable/i;

interface ResourceRow {
  type?: string;
  vmid?: number;
  node?: string;
  tags?: string;
}

const hasMarker = (tags: unknown): boolean =>
  typeof tags === "string" && tags.split(/[;,]/).some((t) => t.trim() === DRILL_MARKER_TAG);

const NET_KEY = /^net\d+$/;

/** True when a netN value carries link_down=1. */
const linkIsDown = (value: string): boolean =>
  value.split(",").some((p) => p.trim() === "link_down=1");

const withLinkDown = (value: string): string =>
  [...value.split(",").filter((p) => !p.trim().startsWith("link_down=")), "link_down=1"].join(",");

const POOL_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const PASSTHROUGH_KEY = /^(hostpci|usb)\d+$/;

/** The keys of a config that pass a host device through, other than a spice USB redirect. */
const passthroughKeys = (config: Record<string, unknown>): string[] =>
  Object.entries(config)
    .filter(([k, v]) => {
      if (!PASSTHROUGH_KEY.test(k)) return false;
      if (k.startsWith("usb") && typeof v === "string") {
        return v.split(",")[0]?.trim() !== "spice";
      }
      return true;
    })
    .map(([k]) => k);

/** The memory of a VM config in MiB: a number, a numeric string or `current=<n>`; absent is 512. */
const memoryOf = (value: unknown): number => {
  if (value === undefined || value === null) return 512;
  const text = String(value).trim();
  const m = /^(?:current=)?(\d+)(?:,.*)?$/.exec(text) ?? /(?:^|,)current=(\d+)/.exec(text);
  return m ? Number(m[1]) : 512;
};

const defaultSleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export const createProxmoxDrillTarget = (opts: ProxmoxDrillTargetOptions): ProxmoxDrillTarget => {
  const { client, node, storage, range } = opts;
  if (!Number.isInteger(range.from) || !Number.isInteger(range.to) || range.from > range.to) {
    throw new PortError("Invalid", "the drill VM id range is not valid");
  }
  const pollMs = opts.pollMs ?? 1000;
  const taskTimeoutMs = opts.taskTimeoutMs ?? 30 * 60_000;
  const restoreTimeoutMs = opts.restoreTimeoutMs ?? 120 * 60_000;
  const { pool, memoryMib } = opts;
  if (pool !== undefined && !POOL_NAME.test(pool)) {
    throw new PortError("Invalid", "the drill pool name is not valid");
  }
  if (memoryMib !== undefined && (!Number.isInteger(memoryMib) || memoryMib < 512)) {
    throw new PortError("Invalid", "the drill memory limit is not valid");
  }
  const sleep = opts.sleep ?? defaultSleep;
  const now = opts.now ?? Date.now;
  const nodePath = `/nodes/${encodeURIComponent(node)}`;
  const vmPath = (vmid: number): string => `${nodePath}/qemu/${vmid}`;

  /** The numeric id of a target, or a refusal when it is outside the pool. */
  const poolId = (target: DrillTarget): number => {
    const vmid = /^[1-9][0-9]*$/.test(target.id) ? Number(target.id) : Number.NaN;
    if (!Number.isInteger(vmid) || vmid < range.from || vmid > range.to) {
      throw new PortError("Forbidden", `target ${target.id} is outside the drill pool`);
    }
    return vmid;
  };

  const labelOf = (vmid: number): DrillTarget => ({ id: String(vmid), label: `drill-${vmid}` });

  const readConfig = async (vmid: number): Promise<Record<string, unknown>> =>
    ((await client.get(`${vmPath(vmid)}/config`)) ?? {}) as Record<string, unknown>;

  const requireMarker = (vmid: number, config: Record<string, unknown>): void => {
    if (!hasMarker(config.tags)) {
      throw new PortError("Forbidden", `target ${vmid} does not carry the drill marker`);
    }
  };

  const waitTask = async (
    upid: unknown,
    what: string,
    budgetMs: number = taskTimeoutMs,
  ): Promise<void> => {
    const task = String(upid);
    const stop = now() + budgetMs;
    for (;;) {
      const state = await pveTaskStatus(client, task);
      if (state.status === "ok") return;
      if (state.status === "failed") {
        throw new PortError("Invalid", `${what} failed: ${state.exitMessage ?? "task failed"}`);
      }
      if (now() >= stop) throw new PortError("Unreachable", `${what} did not finish in time`);
      await sleep(pollMs);
    }
  };

  /** Writes config keys, and waits for the task when Proxmox answers with a UPID (null: applied). */
  const setConfig = async (vmid: number, form: Record<string, string | number>): Promise<void> => {
    const answer = await client.post(`${vmPath(vmid)}/config`, form);
    if (typeof answer === "string" && answer.startsWith("UPID:")) {
      await waitTask(answer, "configure");
    }
  };

  const resources = async (): Promise<ResourceRow[]> =>
    ((await client.get("/cluster/resources", { type: "vm" })) ?? []) as ResourceRow[];

  const inRange = (r: ResourceRow): r is ResourceRow & { vmid: number } =>
    typeof r.vmid === "number" && r.vmid >= range.from && r.vmid <= range.to;

  const destroy = async (vmid: number): Promise<void> => {
    const upid = await client.delete(vmPath(vmid), {
      purge: 1,
      "destroy-unreferenced-disks": 1,
    });
    await waitTask(upid, "destroy");
  };

  /** Polls `attempt` until it returns true or the deadline passes. */
  const until = async (deadline: Date, attempt: () => Promise<boolean>): Promise<boolean> => {
    while (now() < deadline.getTime()) {
      if (await attempt()) return true;
      await sleep(pollMs);
    }
    return false;
  };

  /** Runs one command in the guest: guest-agent exec, then exec-status until it has exited. */
  const execIn =
    (vmid: number): DrillExecFn =>
    async (req): Promise<DrillExecResult> => {
      const { command, inputData } = execCommandOf(req);
      let pid: number;
      try {
        const started = (await client.post(`${vmPath(vmid)}/agent/exec`, {
          command,
          ...(inputData === undefined ? {} : { "input-data": inputData }),
        })) as { pid?: unknown } | null;
        if (typeof started?.pid !== "number") return { kind: "no-agent" };
        pid = started.pid;
      } catch (err) {
        if (isPortError(err, "Forbidden")) throw err;
        const text = err instanceof Error ? err.message : "";
        return NO_AGENT.test(text) ? { kind: "no-agent" } : { kind: "not-found" };
      }
      const stop = now() + req.timeoutSec * 1000;
      for (;;) {
        let st: {
          exited?: unknown;
          exitcode?: unknown;
          signal?: unknown;
          "out-data"?: unknown;
          "err-data"?: unknown;
        } | null;
        try {
          st = (await client.get(`${vmPath(vmid)}/agent/exec-status`, { pid })) as typeof st;
        } catch (err) {
          if (isPortError(err, "Forbidden")) throw err;
          return { kind: "no-agent" };
        }
        if (st?.exited === 1 || st?.exited === true) {
          const code = typeof st.exitcode === "number" ? st.exitcode : st.signal ? 128 : 0;
          return {
            kind: "exited",
            exitCode: code,
            stdout: typeof st["out-data"] === "string" ? st["out-data"] : "",
            stderr: typeof st["err-data"] === "string" ? st["err-data"] : "",
          };
        }
        if (now() >= stop) return { kind: "timeout" };
        await sleep(pollMs);
      }
    };

  const probeOne = async (
    vmid: number,
    check: DrillCheck,
    deadline: Date,
    ctx: { agentUp: boolean },
    secrets: DrillSecrets,
  ): Promise<DrillCheckResult> => {
    const done = (status: DrillCheckResult["status"], detail: string): DrillCheckResult => ({
      check,
      status,
      detail,
    });
    switch (check.kind) {
      case "boot": {
        const up = await until(deadline, async () => {
          try {
            const s = (await client.get(`${vmPath(vmid)}/status/current`)) as {
              status?: string;
            } | null;
            return s?.status === "running";
          } catch (err) {
            if (isPortError(err, "Forbidden")) throw err;
            return false;
          }
        });
        return up ? done("passed", "the VM is running") : done("failed", "the VM did not boot");
      }
      case "agent": {
        if (!ctx.agentUp) return done("not-run", "the VM is not running");
        const ok = await until(deadline, async () => {
          try {
            await client.post(`${vmPath(vmid)}/agent/ping`);
            return true;
          } catch {
            return false;
          }
        });
        ctx.agentUp = ok;
        return ok
          ? done("passed", "the guest agent answered")
          : done("failed", "the guest agent did not answer");
      }
      case "unpack":
        return done("failed", "an unpack check is for archive drills");
      case "command":
      case "http":
      case "database": {
        if (!ctx.agentUp) return done("not-run", "no guest agent");
        return runExecCheck(check, {
          exec: execIn(vmid),
          secrets,
          now,
          sleep,
          pauseMs: opts.retryPauseMs ?? 2000,
        });
      }
      case "file": {
        if (!ctx.agentUp) return done("not-run", "no guest agent");
        if (now() >= deadline.getTime()) return done("failed", "the deadline passed");
        let read: { content?: unknown; truncated?: unknown } | null;
        try {
          read = (await client.get(`${vmPath(vmid)}/agent/file-read`, { file: check.path })) as {
            content?: unknown;
            truncated?: unknown;
          } | null;
        } catch {
          return done("failed", `file not found or not readable: ${check.path}`);
        }
        if (check.sha256 === undefined) return done("passed", `file present: ${check.path}`);
        if (typeof read?.content !== "string" || read.truncated === 1 || read.truncated === true) {
          return done("failed", `file too large to checksum: ${check.path}`);
        }
        const actual = createHash("sha256").update(Buffer.from(read.content, "utf8")).digest("hex");
        return actual === check.sha256.toLowerCase()
          ? done("passed", `file present, checksum matches: ${check.path}`)
          : done("failed", `checksum differs: ${check.path}`);
      }
    }
  };

  return {
    kind: "proxmox",
    capabilities: () => CAPABILITIES,

    async findPoolConflicts() {
      return (await resources())
        .filter(inRange)
        .filter((r) => !hasMarker(r.tags))
        .map((r) => r.vmid);
    },

    async prepare(backup: DrillBackup, o: DrillPrepareOptions): Promise<DrillTarget> {
      if (backup.kind !== "hypervisor-vm") {
        throw new PortError("Invalid", `cannot restore a ${String(backup.kind)} backup`);
      }
      const used = new Set((await resources()).map((r) => r.vmid));
      let vmid: number | undefined;
      if (o.targetId !== undefined) {
        const want = Number(o.targetId);
        if (!Number.isInteger(want) || want < range.from || want > range.to) {
          throw new PortError("Forbidden", `target ${o.targetId} is outside the drill pool`);
        }
        if (used.has(want)) {
          throw new PortError("Conflict", `the drill VM id ${want} is taken`);
        }
        vmid = want;
      } else {
        for (let id = range.from; id <= range.to; id++) {
          if (!used.has(id)) {
            vmid = id;
            break;
          }
        }
      }
      if (vmid === undefined) throw new PortError("Conflict", "no free drill VM id");

      const upid = await client.post(`${nodePath}/qemu`, {
        vmid,
        archive: backup.id,
        storage,
        unique: 1,
        start: 0,
        ...(pool !== undefined ? { pool } : {}),
      });
      try {
        await waitTask(upid, "restore", restoreTimeoutMs);
        const config = await readConfig(vmid);
        // A device passed through from the host would be taken from the original VM on start.
        const devices = passthroughKeys(config);
        if (devices.length > 0) {
          throw new PortError(
            "Invalid",
            `the restored VM passes host devices through (${devices.join(", ")}); the drill is stopped`,
          );
        }
        // Isolation first: every network device gets its link set down.
        const nets: Record<string, string> = {};
        for (const [k, v] of Object.entries(config)) {
          if (NET_KEY.test(k) && typeof v === "string") nets[k] = withLinkDown(v);
        }
        if (Object.keys(nets).length > 0) {
          await setConfig(vmid, nets);
        }
        // Then the marker: the tag teardown looks for, and a description naming the plan.
        const tags = [
          ...(typeof config.tags === "string" ? config.tags.split(/[;,]/).filter(Boolean) : []),
          DRILL_MARKER_TAG,
        ].join(";");
        await setConfig(vmid, {
          tags,
          description: drillMarkerDescription(o.planId),
        });
        // Last: cut the memory of a VM above the limit, and turn the balloon off.
        if (memoryMib !== undefined && memoryOf(config.memory) > memoryMib) {
          await setConfig(vmid, { memory: memoryMib, balloon: 0 });
        }
      } catch (err) {
        // The VM was created by this call, inside the pool, and has never started; remove it so a
        // half-prepared target does not linger without a marker.
        await destroy(vmid).catch(() => undefined);
        throw err;
      }
      return labelOf(vmid);
    },

    async start(target) {
      const vmid = poolId(target);
      const config = await readConfig(vmid);
      requireMarker(vmid, config);
      const devices = passthroughKeys(config);
      if (devices.length > 0) {
        throw new PortError(
          "Forbidden",
          `target ${vmid} passes host devices through (${devices.join(", ")})`,
        );
      }
      if (memoryMib !== undefined && memoryOf(config.memory) > memoryMib) {
        throw new PortError("Forbidden", `target ${vmid} is above the memory limit (not applied)`);
      }
      for (const [k, v] of Object.entries(config)) {
        if (NET_KEY.test(k) && !(typeof v === "string" && linkIsDown(v))) {
          throw new PortError("Forbidden", `target ${vmid} is not isolated (${k} link is up)`);
        }
      }
      await waitTask(await client.post(`${vmPath(vmid)}/status/start`), "start");
    },

    async probe(target, checks, deadline, secrets = {}) {
      const vmid = poolId(target);
      const ctx = { agentUp: true };
      const results: DrillCheckResult[] = [];
      for (const check of checks) {
        const r = await probeOne(vmid, check, deadline, ctx, secrets);
        results.push(r);
        if (check.kind === "boot" && r.status !== "passed") ctx.agentUp = false;
      }
      return results;
    },

    async teardown(target) {
      const vmid = poolId(target);
      let config: Record<string, unknown>;
      try {
        config = await readConfig(vmid);
      } catch (err) {
        if (isPortError(err, "NotFound")) return;
        throw err;
      }
      requireMarker(vmid, config);
      const status = (await client.get(`${vmPath(vmid)}/status/current`)) as {
        status?: string;
      } | null;
      if (status?.status !== "stopped") {
        await waitTask(await client.post(`${vmPath(vmid)}/status/stop`), "stop");
      }
      await destroy(vmid);
    },

    async freeId() {
      const used = new Set((await resources()).map((r) => r.vmid));
      for (let id = range.from; id <= range.to; id++) if (!used.has(id)) return String(id);
      return null;
    },

    async isIdFree(id: string) {
      const want = Number(id);
      if (!Number.isInteger(want) || want < range.from || want > range.to) return false;
      return !(await resources()).some((r) => r.vmid === want);
    },

    async hasFreeId() {
      const used = new Set((await resources()).map((r) => r.vmid));
      for (let id = range.from; id <= range.to; id++) if (!used.has(id)) return true;
      return false;
    },

    async listLeftovers() {
      return (await resources())
        .filter(inRange)
        .filter((r) => hasMarker(r.tags))
        .map((r) => labelOf(r.vmid));
    },
  };
};
