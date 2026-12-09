// In-test Proxmox VE API stand-in. Response shapes follow the PVE 9.3 API viewer (research R2).
// All names, ids and tokens are invented; see README.md.
import { createHash } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";

export const FIXTURE_TOKEN_ID = "infra-plane@pve!ci";
export const FIXTURE_TOKEN_SECRET = "00000000-0000-4000-8000-000000000000";

interface FxSnapshot {
  name: string;
  snaptime: number;
  description: string;
  vmstate: 0 | 1;
  parent?: string;
}

interface FxVm {
  vmid: number;
  node: string;
  name: string;
  type: "qemu" | "lxc";
  template: 0 | 1;
  status: "running" | "stopped";
  lock?: string;
  ignoresShutdown?: boolean;
  snapshotFeature: boolean;
  extraConfig: Record<string, string>;
  snapshots: FxSnapshot[];
}

interface FxTask {
  upid: string;
  node: string;
  lines: string[];
  exitstatus: string;
  tick: number;
}

const GIB = 1024 ** 3;

const seedVms = (): FxVm[] => {
  const vm = (vmid: number, name: string, extra: Partial<FxVm> = {}): FxVm => ({
    vmid,
    node: "pve-a",
    name,
    type: "qemu",
    template: 0,
    status: "running",
    snapshotFeature: true,
    extraConfig: {},
    snapshots: [],
    ...extra,
  });
  return [
    vm(101, "running-vm"),
    vm(102, "stopped-vm", { status: "stopped" }),
    vm(103, "ignores-shutdown", { ignoresShutdown: true }),
    vm(104, "no-snapshot-storage", { snapshotFeature: false }),
    vm(105, "memory-blocked", { extraConfig: { "amd-sev": "type=std" } }),
    vm(106, "locked-vm", { lock: "backup" }),
    vm(107, "a-template", { template: 1, status: "stopped" }),
    vm(108, "a-container", { type: "lxc" }),
    vm(201, "other-node-vm", { node: "pve-b" }),
  ];
};

export interface PveFixture {
  readonly baseUrl: string;
  /** Requests seen, as "METHOD path" (query stripped), for assertions. */
  readonly requests: string[];
  /** Raw form bodies of POST requests, keyed by "METHOD path". */
  readonly bodies: Map<string, string>;
  close(): Promise<void>;
}

export const startPveFixture = async (): Promise<PveFixture> => {
  const vms = seedVms();
  const tasks = new Map<string, FxTask>();
  const requests: string[] = [];
  const bodies = new Map<string, string>();
  let taskSeq = 0;

  const reply = (res: ServerResponse, data: unknown): boolean => {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ data }));
    return true;
  };
  const fail = (res: ServerResponse, status: number, message: string): boolean => {
    res.statusMessage = message;
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ data: null, message }));
    return true;
  };
  const noVm = (res: ServerResponse, node: string, vmid: string): boolean =>
    fail(res, 500, `Configuration file 'nodes/${node}/qemu-server/${vmid}.conf' does not exist`);

  const findVm = (node: string, vmid: string): FxVm | undefined =>
    vms.find((v) => v.node === node && String(v.vmid) === vmid && v.type === "qemu");

  const configOf = (v: FxVm): Record<string, unknown> => {
    const body = {
      name: v.name,
      cores: 2,
      memory: 2048,
      ostype: "l26",
      scsi0: "local-lvm:vm-disk-0,size=10G",
      ...v.extraConfig,
      ...(v.lock ? { lock: v.lock } : {}),
    };
    return { ...body, digest: createHash("sha1").update(JSON.stringify(body)).digest("hex") };
  };

  const makeTask = (v: FxVm, type: string, outcome: "ok" | string): string => {
    taskSeq += 1;
    const upid = `UPID:${v.node}:${String(taskSeq).padStart(8, "0")}:0000ABCD:6A000000:${type}:${v.vmid}:${FIXTURE_TOKEN_ID}:`;
    const failed = outcome !== "ok";
    tasks.set(upid, {
      upid,
      node: v.node,
      lines: [
        `starting task ${upid}`,
        `${type} ${v.vmid}`,
        failed ? `TASK ERROR: ${outcome}` : "TASK OK",
      ],
      exitstatus: failed ? outcome : "OK",
      tick: 0,
    });
    return upid;
  };

  const poll = (t: FxTask): void => {
    t.tick += 1;
  };

  const form = (raw: string): URLSearchParams => new URLSearchParams(raw);

  const route = (
    method: string,
    path: string,
    query: URLSearchParams,
    body: URLSearchParams,
    res: ServerResponse,
  ): boolean => {
    if (method === "GET" && path === "/nodes") {
      return reply(res, [
        { node: "pve-a", status: "online", type: "node", maxcpu: 8, maxmem: 32 * GIB },
        { node: "pve-b", status: "online", type: "node", maxcpu: 8, maxmem: 32 * GIB },
      ]);
    }
    if (method === "GET" && path === "/cluster/resources") {
      return reply(
        res,
        vms.map((v) => ({
          id: `${v.type}/${v.vmid}`,
          type: v.type,
          vmid: v.vmid,
          name: v.name,
          node: v.node,
          status: v.status,
          template: v.template,
          cpu: v.status === "running" ? 0.02 : 0,
          maxcpu: 2,
          mem: v.status === "running" ? GIB : 0,
          maxmem: 2 * GIB,
          disk: 0,
          maxdisk: 10 * GIB,
          uptime: v.status === "running" ? 3600 : 0,
          ...(v.lock ? { lock: v.lock } : {}),
        })),
      );
    }

    const task = /^\/nodes\/([^/]+)\/tasks\/([^/]+)\/(status|log)$/.exec(path);
    if (method === "GET" && task) {
      const t = tasks.get(decodeURIComponent(task[2] ?? ""));
      if (!t || t.node !== task[1]) return fail(res, 500, "no such task");
      poll(t);
      const done = t.tick >= t.lines.length;
      if (task[3] === "status") {
        return reply(
          res,
          done
            ? { status: "stopped", exitstatus: t.exitstatus, upid: t.upid }
            : { status: "running", upid: t.upid },
        );
      }
      const visible = t.lines.slice(0, Math.min(t.tick, t.lines.length));
      const start = Number(query.get("start") ?? 0);
      const limit = Number(query.get("limit") ?? 50);
      if (visible.length === 0) return reply(res, [{ n: 1, t: "no content" }]);
      return reply(
        res,
        visible.slice(start, start + limit).map((text, i) => ({ n: start + i + 1, t: text })),
      );
    }

    const vmRoute = /^\/nodes\/([^/]+)\/qemu\/(\d+)\/(.+)$/.exec(path);
    if (!vmRoute) return fail(res, 404, `Method '${method} ${path}' not implemented`);
    const [, node = "", vmid = "", rest = ""] = vmRoute;
    const v = findVm(node, vmid);
    if (!v) return noVm(res, node, vmid);

    if (method === "GET") {
      if (rest === "status/current") {
        return reply(res, {
          vmid: v.vmid,
          name: v.name,
          status: v.status,
          qmpstatus: v.status,
          cpus: 2,
          cpu: v.status === "running" ? 0.02 : 0,
          mem: v.status === "running" ? GIB : 0,
          maxmem: 2 * GIB,
          disk: 0,
          maxdisk: 10 * GIB,
          uptime: v.status === "running" ? 3600 : 0,
          ...(v.lock ? { lock: v.lock } : {}),
        });
      }
      if (rest === "config") return reply(res, configOf(v));
      if (rest === "feature") {
        return reply(res, { hasFeature: v.snapshotFeature ? 1 : 0, nodes: [] });
      }
      if (rest === "snapshot") {
        const last = v.snapshots.at(-1);
        return reply(res, [
          ...v.snapshots,
          {
            name: "current",
            description: "You are here!",
            running: v.status === "running" ? 1 : 0,
            ...(last ? { parent: last.name } : {}),
          },
        ]);
      }
      return fail(res, 404, `Method 'GET ${path}' not implemented`);
    }

    // POST: every write on a locked VM fails the way PVE does.
    if (v.lock) return fail(res, 500, `VM is locked (${v.lock})`);
    if (rest === "status/start") {
      v.status = "running";
      return reply(res, makeTask(v, "qmstart", "ok"));
    }
    if (rest === "status/shutdown") {
      if (v.status !== "running") return fail(res, 500, `VM ${v.vmid} not running`);
      if (v.ignoresShutdown) {
        return reply(res, makeTask(v, "qmshutdown", "VM quit/powerdown failed - got timeout"));
      }
      v.status = "stopped";
      return reply(res, makeTask(v, "qmshutdown", "ok"));
    }
    if (rest === "status/reboot") {
      if (v.status !== "running") return fail(res, 500, `VM ${v.vmid} not running`);
      return reply(res, makeTask(v, "qmreboot", "ok"));
    }
    if (rest === "snapshot") {
      const name = body.get("snapname") ?? "";
      if (!/^[a-z][a-z0-9_-]+$/i.test(name)) {
        return fail(
          res,
          400,
          "Parameter verification failed. - snapname: value does not match the required pattern",
        );
      }
      const vmstate = body.get("vmstate") === "1" ? 1 : 0;
      if (vmstate === 1 && v.status !== "running")
        return fail(res, 500, "VM not running, cannot save vmstate");
      v.snapshots.push({
        name,
        snaptime: 1_700_000_000 + v.snapshots.length,
        description: body.get("description") ?? "",
        vmstate,
        ...(v.snapshots.at(-1) ? { parent: (v.snapshots.at(-1) as FxSnapshot).name } : {}),
      });
      return reply(res, makeTask(v, "qmsnapshot", "ok"));
    }
    const rb = /^snapshot\/([^/]+)\/rollback$/.exec(rest);
    if (rb) {
      const snap = v.snapshots.find((s) => s.name === decodeURIComponent(rb[1] ?? ""));
      if (!snap) return fail(res, 500, `snapshot '${rb[1]}' does not exist`);
      // A memory-state snapshot resumes running whatever `start` says.
      v.status = snap.vmstate === 1 ? "running" : "stopped";
      return reply(res, makeTask(v, "qmrollback", "ok"));
    }
    return fail(res, 404, `Method 'POST ${path}' not implemented`);
  };

  const server: Server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const url = new URL(req.url ?? "/", "http://fixture");
      const method = req.method ?? "GET";
      const prefix = "/api2/json";
      if (req.headers.authorization !== `PVEAPIToken=${FIXTURE_TOKEN_ID}=${FIXTURE_TOKEN_SECRET}`) {
        return fail(res, 401, "no ticket");
      }
      if (!url.pathname.startsWith(prefix)) return fail(res, 404, "not found");
      const path = url.pathname.slice(prefix.length);
      const raw = Buffer.concat(chunks).toString("utf8");
      requests.push(`${method} ${path}`);
      if (method === "POST") bodies.set(`${method} ${path}`, raw);
      route(method, path, url.searchParams, form(raw), res);
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("fixture did not bind");
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    requests,
    bodies,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
};
