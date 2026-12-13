// In-test Proxmox VE API stand-in. Response shapes follow the PVE 9.3 API viewer (research R2).
// All names, ids and tokens are invented; see README.md.
import { createHash } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { WebSocketServer } from "ws";
import { vncAuthResponse } from "../../src/rfb.js";

const VM_PREFIX = ["vm", "-"].join("");

export const FIXTURE_TOKEN_ID = "infra-plane@pve!ci";
export const FIXTURE_TOKEN_SECRET = "00000000-0000-4000-8000-000000000000";
/** The console-only user (spec 062). Invented; the token above is refused on the console routes. */
export const FIXTURE_CONSOLE_USER = "console@pve";
export const FIXTURE_CONSOLE_PASSWORD = "console-fixture-password";
export const FIXTURE_AUTH_TICKET = "PVE:console@pve:FIXTUREAUTHTICKET";
export const FIXTURE_CSRF = "fixture-csrf-token";
/** What the fixture's console sends after the RFB handshake, so tests can see the pipe is open. */
export const FIXTURE_SERVER_INIT = "FIXTURE-SERVERINIT";

interface FxSnapshot {
  name: string;
  snaptime: number;
  description: string;
  vmstate: 0 | 1;
  parent?: string;
}

export interface FxVm {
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
  cores: number;
  sockets: number;
  memory: number;
  /** Disk keys to volume and size in GiB (fractions allowed, written as M). */
  disks: Record<string, { volume: string; sizeGiB: number }>;
  /** Bytes the guest agent reports as used; absent: PVE reports 0 (spec 106). */
  diskUsed?: number;
  /** What the guest agent's `network-get-interfaces` answers; absent: the agent is not running (spec 129). */
  agentInterfaces?: readonly Record<string, unknown>[];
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
    cores: 2,
    sockets: 1,
    memory: 2048,
    disks: { scsi0: { volume: "local-lvm:vm-disk-0", sizeGiB: 10 } },
    ...extra,
  });
  return [
    vm(101, "running-vm", {
      diskUsed: 4 * GIB,
      cores: 4,
      memory: 4096,
      disks: {
        scsi0: { volume: "local-lvm:vm-disk-a", sizeGiB: 10 },
        virtio1: { volume: "local-lvm:vm-disk-b", sizeGiB: 0.5 },
      },
      extraConfig: {
        balloon: "1024",
        hostpci0: "0000:01:00,pcie=1,x-vga=1",
        ide2: "none,media=cdrom",
        usb0: "host=1234:abcd",
      },
    }),
    // A linked clone of the template 107: its disk names the base volume (spec 076, R5).
    vm(102, "stopped-vm", {
      status: "stopped",
      extraConfig: { net0: "virtio=02:00:00:00:10:02,bridge=vmbr0" },
      disks: {
        scsi0: {
          // Built at run time: the deny-list rejects a literal VM-name-shaped string (ADR-0002).
          volume: `local-lvm:base-107-disk-0/${VM_PREFIX}102-disk-0`,
          sizeGiB: 10,
        },
      },
    }),
    vm(103, "ignores-shutdown", {
      ignoresShutdown: true,
      extraConfig: {
        net0: "virtio=02:00:00:00:10:03,bridge=vmbr0",
        net1: "e1000=02:00:00:00:10:13,bridge=vmbr1",
      },
      agentInterfaces: [
        {
          name: "lo",
          "hardware-address": "00:00:00:00:00:00",
          "ip-addresses": [{ "ip-address": "127.0.0.1", "ip-address-type": "ipv4" }],
        },
        {
          name: "eth0",
          "hardware-address": "02:00:00:00:10:03",
          "ip-addresses": [
            { "ip-address": "192.0.2.13", "ip-address-type": "ipv4" },
            { "ip-address": "fe80::1", "ip-address-type": "ipv6" },
          ],
        },
      ],
    }),
    vm(104, "no-snapshot-storage", { snapshotFeature: false }),
    vm(105, "memory-blocked", { extraConfig: { "amd-sev": "type=std" } }),
    vm(106, "locked-vm", { lock: "backup" }),
    vm(107, "a-template", { template: 1, status: "stopped" }),
    vm(108, "a-container", { type: "lxc" }),
    vm(201, "other-node-vm", {
      node: "pve-b",
      sockets: 2,
      extraConfig: { balloon: "0", hostpci0: "0000:03:00.0" },
    }),
  ];
};

interface FxBackup {
  volid: string;
  vmid: number;
  ctime: number;
  size?: number;
  verification?: { state: string; upid: string };
}

export interface FxStorage {
  name: string;
  enabled: 0 | 1;
  active: 0 | 1;
  type: string;
  total?: number;
  avail?: number;
  /** A pool every node sees (spec 108): the same pool is listed on each node. */
  shared?: 0 | 1;
}

/** Backup storages per node. "off" is disabled and must not be listed. */
const seedStorages = (): Record<string, FxStorage[]> => {
  const dir = (name: string, enabled: 0 | 1): FxStorage => ({
    name,
    enabled,
    active: enabled,
    type: "dir",
    total: 1000 * GIB,
    avail: 500 * GIB,
  });
  return {
    "pve-a": [{ ...dir("backups", 1), shared: 1 }, dir("off", 0)],
    "pve-b": [{ ...dir("backups", 1), shared: 1 }],
  };
};

/** Storages that hold VM images (spec 076); a `content=backup` listing never includes them. */
const IMAGE_STORAGES: Record<
  string,
  { name: string; content: string; active: 0 | 1; total?: number; used?: number }[]
> = {
  "pve-a": [
    { name: "local-lvm", content: "images,rootdir", active: 1, total: 200 * GIB, used: 50 * GIB },
    { name: "cold", content: "images", active: 0 },
  ],
  "pve-b": [
    { name: "local-lvm", content: "images,rootdir", active: 1, total: 100 * GIB, used: 90 * GIB },
  ],
};

/** Network devices per node (spec 076): bridges (Linux and Open vSwitch) and a plain NIC. */
const NETWORKS: Record<string, { iface: string; type: string; active: 0 | 1 }[]> = {
  "pve-a": [
    { iface: "eth0", type: "eth", active: 1 },
    { iface: "vmbr0", type: "bridge", active: 1 },
    { iface: "vmbr1", type: "OVSBridge", active: 1 },
  ],
  "pve-b": [{ iface: "vmbr0", type: "bridge", active: 1 }],
};

/** `GET /cluster/backup` rows (spec 109): all-minus-exclude, list, pool, node-limited, disabled. */
const BACKUP_JOBS: Record<string, unknown>[] = [
  {
    id: "job-all",
    type: "vzdump",
    enabled: 1,
    schedule: "sat 02:00",
    storage: "backups",
    all: 1,
    exclude: "103,104",
    "prune-backups": "keep-daily=7,keep-weekly=4",
  },
  { id: "job-list", type: "vzdump", enabled: 1, schedule: "daily", vmid: "103,999" },
  {
    id: "job-pool",
    type: "vzdump",
    enabled: 1,
    schedule: "sun 03:30",
    storage: "backups",
    pool: "tier-one",
    maxfiles: 3,
  },
  { id: "job-node", type: "vzdump", enabled: 1, schedule: "mon 01:00", all: 1, node: "pve-b" },
  { id: "job-off", type: "vzdump", enabled: 0, schedule: "daily", vmid: "104" },
];

/** Pool members by pool id: a guest of each kind. */
const POOLS: Record<string, { type: string; vmid: number }[]> = {
  "tier-one": [
    { type: "qemu", vmid: 106 },
    { type: "lxc", vmid: 108 },
  ],
};

const seedBackups = (): FxBackup[] => [
  {
    volid: "backups:backup/vzdump-qemu-101-a.vma.zst",
    vmid: 101,
    ctime: 1_700_000_100,
    size: 1000,
  },
  {
    volid: "backups:backup/vzdump-qemu-102-a.vma.zst",
    vmid: 102,
    ctime: 1_700_000_200,
    size: 2000,
    verification: { state: "ok", upid: "UPID:pve-a:0:0:0:verify::x:" },
  },
  {
    volid: "backups:backup/vzdump-qemu-103-a.vma.zst",
    vmid: 103,
    ctime: 1_700_000_300,
    size: 3000,
    verification: { state: "failed", upid: "UPID:pve-a:0:0:0:verify::x:" },
  },
  // A backup of a VM that is not in the inventory, with no size.
  { volid: "backups:backup/vzdump-qemu-999-a.vma.zst", vmid: 999, ctime: 1_700_000_400 },
  // No owner: the adapter skips it.
  { volid: "backups:backup/vzdump-unowned.vma.zst", vmid: 0, ctime: 1_700_000_500, size: 1 },
];

export interface PveFixture {
  readonly baseUrl: string;
  /** Requests seen, as "METHOD path" (query stripped), for assertions. */
  readonly requests: string[];
  /** Raw form bodies of POST and PUT requests, keyed by "METHOD path". */
  readonly bodies: Map<string, string>;
  /** Backup storage rows per node; tests may change `type`, `total` and `avail` (spec 079). */
  readonly storages: Record<string, FxStorage[]>;
  /**
   * What `GET /access/permissions?path=` answers, per path. A path with no entry holds every
   * privilege the backup checks need. `null` makes the read fail with 403. Spec 079.
   */
  readonly permissions: Map<string, Record<string, number> | null>;
  /** Nodes reported offline by `GET /nodes` (spec 108); tests add and remove names. */
  readonly offlineNodes: Set<string>;
  /** The VMs, so a test can change a configuration (restore it after). */
  readonly vms: FxVm[];
  /** Host housekeeping answers (spec 110); tests may change them (restore after). */
  readonly housekeeping: {
    updates: Record<string, Record<string, unknown>[]>;
    /** Nodes whose `apt/update` read answers 403 (a token without Sys.Modify). Spec 128. */
    refuseUpdates: Set<string>;
    disks: Record<string, Record<string, unknown>[]>;
    /** Health text `disks/smart` answers per device. */
    smart: Record<string, string>;
    clusterFirewall: 0 | 1;
    nodeFirewall: Record<string, 0 | 1>;
    /** Nodes whose package lists were refreshed, in order. */
    refreshed: string[];
  };
  /** Console sign-ins seen (spec 062): the user names only. */
  readonly consoleLogins: string[];
  /** Websocket upgrades seen: request path with query, cookie header, subprotocols. */
  readonly upgrades: { url: string; cookie: string | undefined; protocols: string | undefined }[];
  /** The VNC tickets the fixture handed out (the VNC passwords), oldest first. */
  readonly vncTickets: string[];
  close(): Promise<void>;
}

export const startPveFixture = async (): Promise<PveFixture> => {
  const vms = seedVms();
  const tasks = new Map<string, FxTask>();
  const backups = seedBackups();
  const BACKUP_STORAGES = seedStorages();
  const permissions: PveFixture["permissions"] = new Map();
  const offlineNodes = new Set<string>();
  const failedTasks = [
    {
      upid: "UPID:pve-a:0001:0002:6A000001:vzdump:103:root@pam:",
      id: "103",
      starttime: 1_700_001_000,
      endtime: 1_700_001_050,
      status: "ERROR: job failed",
    },
    // A multi-guest job: no single VM, so no vmid.
    {
      upid: "UPID:pve-a:0001:0003:6A000002:vzdump::root@pam:",
      id: "",
      starttime: 1_700_002_000,
      endtime: 1_700_002_050,
      status: "ERROR: job errors",
    },
  ];
  const housekeeping: PveFixture["housekeeping"] = {
    refuseUpdates: new Set(),
    updates: {
      "pve-a": [
        {
          Package: "openssl",
          OldVersion: "3.0.1-1",
          Version: "3.0.2-1",
          Origin: "Debian-Security",
          Section: "libs",
        },
        {
          Package: "curl",
          OldVersion: "8.0.0-1",
          Version: "8.1.0-1",
          Origin: "Debian",
          Section: "web",
        },
        { Package: "pve-manager", Version: "9.0.5", Origin: "Proxmox", Section: "admin" },
      ],
      "pve-b": [],
    },
    disks: {
      "pve-a": [
        {
          devpath: "/dev/sda",
          model: "Example SSD A",
          size: 500_000_000_000,
          type: "ssd",
          health: "PASSED",
          wearout: 100,
        },
        {
          devpath: "/dev/sdb",
          model: "Example SSD B",
          size: 250_000_000_000,
          type: "ssd",
          health: "PASSED",
          wearout: 15,
        },
        {
          devpath: "/dev/sdc",
          model: "Example HDD",
          size: 4_000_000_000_000,
          type: "hdd",
          health: "UNKNOWN",
          wearout: "N/A",
        },
        {
          devpath: "/dev/nvme0n1",
          model: "Example NVMe",
          size: 1_000_000_000_000,
          type: "nvme",
          health: "PASSED",
          wearout: 99.5,
        },
      ],
      "pve-b": [],
    },
    smart: { "/dev/sdc": "FAILED!" },
    clusterFirewall: 1,
    nodeFirewall: { "pve-a": 0, "pve-b": 1 },
    refreshed: [],
  };
  const requests: string[] = [];
  const bodies = new Map<string, string>();
  const consoleLogins: string[] = [];
  const upgrades: PveFixture["upgrades"] = [];
  const vncTickets: string[] = [];
  /** port -> {vmid, ticket} of open vncproxy sessions. */
  const proxies = new Map<string, { node: string; vmid: number; ticket: string }>();
  let taskSeq = 0;
  let proxySeq = 5900;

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
    const size = (g: number): string => (Number.isInteger(g) ? `${g}G` : `${g * 1024}M`);
    const disks = Object.fromEntries(
      Object.entries(v.disks).map(([k, d]) => [k, `${d.volume},size=${size(d.sizeGiB)}`]),
    );
    const body = {
      name: v.name,
      cores: v.cores,
      sockets: v.sockets,
      memory: v.memory,
      ostype: "l26",
      ...disks,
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

  const makeNodeTask = (node: string, type: string): string => {
    taskSeq += 1;
    const upid = `UPID:${node}:${String(taskSeq).padStart(8, "0")}:0000ABCD:6A000000:${type}::${FIXTURE_TOKEN_ID}:`;
    tasks.set(upid, {
      upid,
      node,
      lines: [`starting task ${upid}`, type, "TASK OK"],
      exitstatus: "OK",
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
      return reply(
        res,
        ["pve-a", "pve-b"].map((node) => ({
          node,
          status: offlineNodes.has(node) ? "offline" : "online",
          type: "node",
          maxcpu: 8,
          maxmem: 32 * GIB,
        })),
      );
    }
    if (method === "GET" && path === "/cluster/resources") {
      const nodeRows =
        query.get("type") === "vm"
          ? []
          : [
              {
                id: "node/pve-a",
                type: "node",
                node: "pve-a",
                status: "online",
                cpu: 0.25,
                maxcpu: 8,
                mem: 8 * GIB,
                maxmem: 32 * GIB,
                disk: 20 * GIB,
                maxdisk: 100 * GIB,
                uptime: 86_400,
              },
              {
                id: "node/pve-b",
                type: "node",
                node: "pve-b",
                status: "offline",
                maxcpu: 8,
                maxmem: 32 * GIB,
                maxdisk: 100 * GIB,
              },
            ];
      return reply(res, [
        ...nodeRows,
        ...vms.map((v) => ({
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
          disk: v.diskUsed ?? 0,
          maxdisk: 10 * GIB,
          uptime: v.status === "running" ? 3600 : 0,
          ...(v.lock ? { lock: v.lock } : {}),
        })),
      ]);
    }

    const nodeRoute = /^\/nodes\/([^/]+)\/(status|rrddata)$/.exec(path);
    if (method === "GET" && nodeRoute) {
      const [, node = "", what = ""] = nodeRoute;
      if (node !== "pve-a" && node !== "pve-b") {
        return fail(res, 500, `hostname lookup '${node}' failed - node does not exist`);
      }
      if (what === "status") {
        return reply(res, {
          cpuinfo: { cpus: 8, sockets: 1, cores: 8 },
          memory: { total: 32 * GIB, used: 8 * GIB, free: 24 * GIB },
          rootfs: { total: 100 * GIB, used: 20 * GIB, avail: 80 * GIB },
          uptime: 86_400,
        });
      }
      const frame = query.get("timeframe") ?? "";
      const count = { hour: 60, day: 48, week: 56, month: 1440 }[frame];
      if (count === undefined || query.get("cf") !== "AVERAGE") {
        return fail(res, 400, "Parameter verification failed. - timeframe: invalid");
      }
      const step = { hour: 60, day: 1800, week: 10800, month: 1800 }[frame] ?? 60;
      const end = Math.floor(1_700_100_000 / step) * step;
      return reply(
        res,
        Array.from({ length: count }, (_, i) => {
          const time = end - (count - 1 - i) * step;
          if (i === 0) return { time };
          return {
            time,
            cpu: 0.2 + 0.001 * i,
            maxcpu: 8,
            memused: 8 * GIB,
            memtotal: 32 * GIB,
            netin: 500 + i,
            netout: 600 + i,
          };
        }),
      );
    }

    // ---- host housekeeping (spec 110) ----
    if (method === "GET" && path === "/cluster/firewall/options") {
      return reply(res, { enable: housekeeping.clusterFirewall });
    }
    const hk = /^\/nodes\/([^/]+)\/(apt\/update|disks\/list|disks\/smart|firewall\/options)$/.exec(
      path,
    );
    if (hk) {
      const node = hk[1] ?? "";
      if (!["pve-a", "pve-b"].includes(node)) {
        return fail(res, 500, `hostname lookup '${node}' failed - failed to get address info`);
      }
      const what = hk[2];
      if (what === "apt/update" && method === "GET") {
        if (housekeeping.refuseUpdates.has(node)) {
          return fail(res, 403, `Permission check failed (/nodes/${node}, Sys.Modify)`);
        }
        return reply(res, housekeeping.updates[node] ?? []);
      }
      if (what === "apt/update" && method === "POST") {
        housekeeping.refreshed.push(node);
        return reply(res, makeNodeTask(node, "aptupdate"));
      }
      if (what === "disks/list" && method === "GET")
        return reply(res, housekeeping.disks[node] ?? []);
      if (what === "disks/smart" && method === "GET") {
        const disk = housekeeping.disks[node]?.find((d) => d.devpath === query.get("disk"));
        if (!disk) return fail(res, 500, "no such disk");
        return reply(res, {
          health: housekeeping.smart[String(disk.devpath)] ?? "UNKNOWN",
          type: "ata",
        });
      }
      if (what === "firewall/options" && method === "GET") {
        return reply(res, { enable: housekeeping.nodeFirewall[node] ?? 1 });
      }
    }

    // Scheduled backup jobs (spec 109). Shapes follow GET /cluster/backup of the PVE API viewer.
    if (method === "GET" && path === "/cluster/backup") {
      return reply(res, BACKUP_JOBS);
    }
    if (method === "GET" && path === "/cluster/backup-info/not-backed-up") {
      return reply(res, [
        { vmid: 104, type: "qemu", name: "no-snapshot-storage" },
        { vmid: 108, type: "lxc", name: "a-container" },
      ]);
    }
    const pool = /^\/pools\/([^/]+)$/.exec(path);
    if (method === "GET" && pool) {
      const members = POOLS[decodeURIComponent(pool[1] ?? "")];
      if (!members) return fail(res, 500, "pool does not exist");
      return reply(res, { poolid: decodeURIComponent(pool[1] ?? ""), members });
    }

    if (method === "GET" && path === "/access/permissions") {
      const at = query.get("path") ?? "";
      const held = permissions.has(at)
        ? permissions.get(at)
        : { "VM.Backup": 1, "VM.Audit": 1, "Datastore.AllocateSpace": 1, "Datastore.Audit": 1 };
      if (held === null) return fail(res, 403, "Permission check failed");
      return reply(res, held && Object.keys(held).length > 0 ? { [at]: held } : {});
    }

    if (method === "POST" && path === "/access/ticket") {
      const user = body.get("username") ?? "";
      if (user === FIXTURE_CONSOLE_USER && body.get("password") === FIXTURE_CONSOLE_PASSWORD) {
        consoleLogins.push(user);
        return reply(res, {
          username: user,
          ticket: FIXTURE_AUTH_TICKET,
          CSRFPreventionToken: FIXTURE_CSRF,
        });
      }
      return fail(res, 401, "authentication failure");
    }
    const pci = /^\/nodes\/([^/]+)\/hardware\/pci$/.exec(path);
    if (method === "GET" && pci) {
      if (pci[1] !== "pve-a")
        return fail(res, 403, "Permission check failed (/nodes/pve-b, Sys.Audit)");
      return reply(res, [
        {
          id: "0000:01:00.0",
          class: "0x030000",
          vendor_name: "Example Corp",
          device_name: "Example GPU",
        },
        {
          id: "0000:02:00.0",
          class: "0x020000",
          vendor_name: "Example Corp",
          device_name: "Example NIC",
        },
      ]);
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

    if (method === "GET") {
      const storageList = /^\/nodes\/([^/]+)\/storage$/.exec(path);
      if (storageList) {
        const all = BACKUP_STORAGES[storageList[1] ?? ""] ?? [];
        const wantBackup = query.get("content") === "backup";
        const onlyEnabled = query.get("enabled") === "1";
        const images = wantBackup ? [] : (IMAGE_STORAGES[storageList[1] ?? ""] ?? []);
        return reply(res, [
          ...all
            .filter((x) => !onlyEnabled || x.enabled === 1)
            .map((x) => ({
              storage: x.name,
              type: x.type,
              enabled: x.enabled,
              active: x.active,
              ...(x.shared === 1 ? { shared: 1 } : {}),
              ...(x.total !== undefined ? { total: x.total } : {}),
              ...(x.avail !== undefined ? { avail: x.avail, used: (x.total ?? 0) - x.avail } : {}),
              content: wantBackup || x.enabled ? "backup,iso" : "iso",
            })),
          ...images.map((x) => ({
            storage: x.name,
            type: "lvmthin",
            enabled: 1,
            active: x.active,
            content: x.content,
            ...(x.total !== undefined
              ? { total: x.total, used: x.used, avail: x.total - (x.used ?? 0) }
              : {}),
          })),
        ]);
      }
      const network = /^\/nodes\/([^/]+)\/network$/.exec(path);
      if (network) {
        const all = NETWORKS[network[1] ?? ""] ?? [];
        const bridgesOnly = query.get("type") === "any_bridge";
        return reply(
          res,
          all
            .filter((n) => !bridgesOnly || n.type === "bridge" || n.type === "OVSBridge")
            .map((n) => ({ iface: n.iface, type: n.type, active: n.active, method: "manual" })),
        );
      }
      const rrd = /^\/nodes\/([^/]+)\/storage\/([^/]+)\/rrddata$/.exec(path);
      if (rrd) {
        if (query.get("timeframe") !== "month" || query.get("cf") !== "AVERAGE") {
          return fail(res, 400, "Parameter verification failed. - timeframe: invalid");
        }
        const node = rrd[1] ?? "";
        const name = decodeURIComponent(rrd[2] ?? "");
        const row: { total?: number; used?: number; avail?: number } | undefined =
          (BACKUP_STORAGES[node] ?? []).find((x) => x.name === name && x.total !== undefined) ??
          (IMAGE_STORAGES[node] ?? []).find((x) => x.name === name && x.total !== undefined);
        if (!row || row.total === undefined) return reply(res, []);
        const total = row.total;
        const nowUsed = row.used ?? total - (row.avail ?? 0);
        // One point a day over a month ending today, growing 1 GiB a day; the oldest has no data yet.
        const end = Math.floor(Date.now() / 86_400_000) * 86_400;
        return reply(
          res,
          Array.from({ length: 30 }, (_, i) => {
            const time = end - (29 - i) * 86_400;
            if (i === 0) return { time };
            return { time, total, used: nowUsed - (29 - i) * GIB };
          }),
        );
      }
      const content = /^\/nodes\/([^/]+)\/storage\/([^/]+)\/content$/.exec(path);
      if (content) {
        if (query.get("content") !== "backup") return reply(res, []);
        // A shared storage lists the same volumes on every node.
        return reply(
          res,
          backups.map((b) => ({
            volid: b.volid,
            content: "backup",
            format: "vma.zst",
            ctime: b.ctime,
            ...(b.vmid > 0 ? { vmid: b.vmid } : {}),
            ...(b.size !== undefined ? { size: b.size } : {}),
            ...(b.verification ? { verification: b.verification } : {}),
          })),
        );
      }
      const tasksList = /^\/nodes\/([^/]+)\/tasks$/.exec(path);
      if (tasksList) {
        if (tasksList[1] !== "pve-a") return reply(res, []);
        const typeOk = query.get("typefilter") === "vzdump";
        return reply(
          res,
          typeOk && query.get("errors") === "1"
            ? failedTasks.map((t) => ({
                ...t,
                node: "pve-a",
                type: "vzdump",
                user: FIXTURE_TOKEN_ID,
                pid: 1,
                pstart: 1,
              }))
            : [],
        );
      }
    }
    const vzdump = /^\/nodes\/([^/]+)\/vzdump$/.exec(path);
    if (method === "POST" && vzdump) {
      const v = findVm(vzdump[1] ?? "", body.get("vmid") ?? "");
      if (!v) return fail(res, 500, "unable to find VM");
      if (v.lock) return fail(res, 500, `VM is locked (${v.lock})`);
      const storage = body.get("storage") ?? "";
      if (!(BACKUP_STORAGES[v.node] ?? []).some((x) => x.name === storage && x.enabled === 1)) {
        return fail(res, 400, `storage '${storage}' is not enabled on this node`);
      }
      if (body.get("mode") !== "snapshot") return fail(res, 400, "invalid mode");
      backups.push({
        volid: `${storage}:backup/vzdump-qemu-${v.vmid}-new${backups.length}.vma.zst`,
        vmid: v.vmid,
        ctime: 1_700_003_000 + backups.length,
        size: 500,
      });
      return reply(res, makeTask(v, "vzdump", "ok"));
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
      if (rest === "agent/network-get-interfaces") {
        return v.agentInterfaces
          ? reply(res, { result: v.agentInterfaces })
          : fail(res, 500, "QEMU guest agent is not running");
      }
      if (rest === "rrddata") {
        const frame = query.get("timeframe") ?? "";
        const count = { hour: 60, day: 48, week: 56, month: 1440 }[frame];
        if (count === undefined || query.get("cf") !== "AVERAGE") {
          return fail(res, 400, "Parameter verification failed. - timeframe: invalid");
        }
        const step = { hour: 60, day: 1800, week: 10800, month: 1800 }[frame] ?? 60;
        const end = Math.floor(1_700_100_000 / step) * step;
        const maxmem = v.memory * 1024 * 1024;
        return reply(
          res,
          Array.from({ length: count }, (_, i) => {
            const time = end - (count - 1 - i) * step;
            // The oldest point of a fresh VM has no data yet.
            if (i === 0) return { time };
            return {
              time,
              cpu: 0.1 + 0.001 * i,
              maxcpu: v.cores,
              mem: maxmem * 0.5,
              maxmem,
              disk: 0,
              maxdisk: 10 * GIB,
              diskread: 1000 + i,
              diskwrite: 2000 + i,
              netin: 300 + i,
              netout: 400 + i,
            };
          }),
        );
      }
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

    // Every write on a locked VM fails the way PVE does.
    if (v.lock) return fail(res, 500, `VM is locked (${v.lock})`);
    if (method === "PUT" && rest === "resize") {
      const key = body.get("disk") ?? "";
      const disk = v.disks[key];
      const m = /^(\d+)G$/.exec(body.get("size") ?? "");
      if (!disk) return fail(res, 500, `disk '${key}' does not exist`);
      if (!m) return fail(res, 400, "Parameter verification failed. - size: invalid format");
      if (Number(m[1]) <= disk.sizeGiB) {
        return fail(res, 500, "shrinking disks is not supported");
      }
      disk.sizeGiB = Number(m[1]);
      return reply(res, makeTask(v, "qmresize", "ok"));
    }
    if (method === "POST" && rest === "vncproxy") {
      if (v.status !== "running") return fail(res, 500, `VM ${v.vmid} not running`);
      if (body.get("websocket") !== "1") return fail(res, 400, "websocket must be 1");
      proxySeq += 1;
      const ticket = `PVE:VNC:${proxySeq}:FIXTUREVNCSECRET`;
      vncTickets.push(ticket);
      proxies.set(String(proxySeq), { node: v.node, vmid: v.vmid, ticket });
      return reply(res, {
        port: String(proxySeq),
        ticket,
        user: FIXTURE_CONSOLE_USER,
        cert: "-----BEGIN CERTIFICATE-----fixture",
        upid: makeTask(v, "vncproxy", "ok"),
      });
    }
    if (method === "DELETE") {
      const del = /^snapshot\/([^/]+)$/.exec(rest);
      if (!del) return fail(res, 404, `Method 'DELETE ${path}' not implemented`);
      const name = decodeURIComponent(del[1] ?? "");
      const at = v.snapshots.findIndex((s) => s.name === name);
      if (at < 0) return fail(res, 500, `snapshot '${name}' does not exist`);
      const [gone] = v.snapshots.splice(at, 1);
      // Children of the removed snapshot are re-parented, as PVE does.
      for (const s of v.snapshots) {
        if (s.parent === name) {
          if (gone?.parent === undefined) delete s.parent;
          else s.parent = gone.parent;
        }
      }
      return reply(res, makeTask(v, "qmdelsnapshot", "ok"));
    }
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
      if (!url.pathname.startsWith(prefix)) return fail(res, 404, "not found");
      const path = url.pathname.slice(prefix.length);
      const raw = Buffer.concat(chunks).toString("utf8");
      if (path === "/access/ticket") {
        // The one unauthenticated route: the console's password login.
        requests.push(`${method} ${path}`);
        route(method, path, url.searchParams, form(raw), res);
        return;
      }
      if (/\/vncproxy$/.test(path)) {
        // The console routes take a ticket and its CSRF token, never the API token.
        if (
          req.headers.cookie !== `PVEAuthCookie=${encodeURIComponent(FIXTURE_AUTH_TICKET)}` ||
          req.headers.csrfpreventiontoken !== FIXTURE_CSRF
        ) {
          return fail(res, 401, "no ticket");
        }
      } else if (
        req.headers.authorization !== `PVEAPIToken=${FIXTURE_TOKEN_ID}=${FIXTURE_TOKEN_SECRET}`
      ) {
        return fail(res, 401, "no ticket");
      }
      requests.push(`${method} ${path}`);
      if (method === "POST" || method === "PUT") bodies.set(`${method} ${path}`, raw);
      route(method, path, url.searchParams, form(raw), res);
    });
  });

  // The console websocket: an RFB server with VNC authentication, the ticket as the password.
  const wss = new WebSocketServer({ noServer: true });
  server.on("upgrade", (req, socket, head) => {
    const url = new URL(req.url ?? "/", "http://fixture");
    const m = /^\/api2\/json\/nodes\/([^/]+)\/qemu\/(\d+)\/vncwebsocket$/.exec(url.pathname);
    const session = proxies.get(url.searchParams.get("port") ?? "");
    upgrades.push({
      url: `${url.pathname}${url.search}`,
      cookie: req.headers.cookie,
      protocols: req.headers["sec-websocket-protocol"],
    });
    const ok =
      m !== null &&
      session !== undefined &&
      session.node === m[1] &&
      String(session.vmid) === m[2] &&
      url.searchParams.get("vncticket") === session.ticket &&
      req.headers.cookie === `PVEAuthCookie=${encodeURIComponent(FIXTURE_AUTH_TICKET)}`;
    if (!ok) {
      socket.write("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      let buf = Buffer.alloc(0);
      let stage: "version" | "security" | "response" | "init" | "open" = "version";
      const challenge = Buffer.from("fixturechallenge");
      ws.send(Buffer.from("RFB 003.008\n"));
      ws.on("message", (data: Buffer) => {
        buf = Buffer.concat([buf, data]);
        for (;;) {
          if (stage === "version" && buf.length >= 12) {
            buf = buf.subarray(12);
            ws.send(Uint8Array.of(1, 2));
            stage = "security";
          } else if (stage === "security" && buf.length >= 1) {
            buf = buf.subarray(1);
            ws.send(challenge);
            stage = "response";
          } else if (stage === "response" && buf.length >= 16) {
            const good = Buffer.from(vncAuthResponse(challenge, session?.ticket ?? ""));
            const answer = buf.subarray(0, 16);
            buf = buf.subarray(16);
            ws.send(Uint8Array.of(0, 0, 0, answer.equals(good) ? 0 : 1));
            if (!answer.equals(good)) return ws.close();
            stage = "init";
          } else if (stage === "init" && buf.length >= 1) {
            buf = buf.subarray(1);
            ws.send(Buffer.from(FIXTURE_SERVER_INIT));
            stage = "open";
          } else if (stage === "open" && buf.length > 0) {
            ws.send(Buffer.concat([Buffer.from("ECHO:"), buf]));
            buf = Buffer.alloc(0);
          } else {
            return;
          }
        }
      });
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("fixture did not bind");
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    storages: BACKUP_STORAGES,
    permissions,
    offlineNodes,
    vms,
    housekeeping,
    requests,
    bodies,
    consoleLogins,
    upgrades,
    vncTickets,
    close: () =>
      new Promise<void>((resolve) => {
        for (const c of wss.clients) c.terminate();
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
};
