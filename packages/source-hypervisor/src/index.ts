// Live-state context source over the hypervisor port (research R3, ADR-0015). It imports the
// core only. Items are never stored: every read goes to the hypervisor, and the version of an
// item is the time it was read, so a live citation is "as of <time>" and never stale.
import {
  type ContextSourcePort,
  type CurrentVersion,
  type HvNode,
  type HypervisorPort,
  isPortError,
  PortError,
  type SourceCapabilities,
  type SourceHit,
  type SourceItem,
  type SourceRef,
  type Vm,
} from "@infra-plane/core";

export interface HypervisorSourceOptions {
  /** Stable name shown to the operator. Default "hypervisor". */
  readonly name?: string;
  /** Base URL of this UI, for citation links. Null or absent: items carry no link. */
  readonly uiBaseUrl?: string | null;
  readonly clock?: () => Date;
}

const CAPABILITIES: SourceCapabilities = {
  currentVersion: true,
  versionBasis: "live",
  kind: "live",
};

/** Words that make the whole inventory relevant. */
const INVENTORY_WORDS = new Set([
  "vm",
  "vms",
  "node",
  "nodes",
  "inventory",
  "running",
  "stopped",
  "paused",
  "unknown",
  "online",
  "offline",
  "locked",
  "lock",
]);
/** Words too generic to identify one named VM or node. */
const GENERIC_NAME_WORDS = new Set(["vm", "vms", "node", "nodes"]);

const wordsOf = (s: string): string[] => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/** True when `name` appears in `text` as a whole word or word sequence. */
const mentions = (textWords: readonly string[], name: string): boolean => {
  const n = wordsOf(name);
  if (n.length === 0) return false;
  for (let i = 0; i + n.length <= textWords.length; i++) {
    if (n.every((w, j) => textWords[i + j] === w)) return true;
  }
  return false;
};

const nameScore = (queryWords: readonly string[], name: string): number => {
  let score = mentions(queryWords, name) ? 10 : 0;
  const set = new Set(queryWords);
  for (const w of wordsOf(name)) {
    if (w.length >= 2 && !GENERIC_NAME_WORDS.has(w) && set.has(w)) score++;
  }
  return score;
};

const GiB = 1024 ** 3;
const fmtMem = (b: number): string => `${(b / GiB).toFixed(1)} GiB`;
const fmtUptime = (sec: number): string => {
  if (sec <= 0) return "0m";
  const d = Math.floor(sec / 86_400);
  const h = Math.floor((sec % 86_400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${m}m` : `${m}m`;
};
const fmtCpu = (vm: Vm): string => `${Math.round(vm.cpu.used * 100)}% of ${vm.cpu.count}`;

/** One whole line per VM; chunking never splits a table row (R3). */
const vmRow = (vm: Vm): string =>
  [
    vm.name,
    `vmid ${vm.ref.vmid}`,
    `node ${vm.ref.node}`,
    `status ${vm.status}`,
    `lock ${vm.lock ?? "none"}`,
    `cpu ${fmtCpu(vm)} cores`,
    `memory ${fmtMem(vm.memory.used)} of ${fmtMem(vm.memory.max)}`,
    `uptime ${fmtUptime(vm.uptimeSec)}`,
  ].join(" | ");

const vmSheet = (vm: Vm): string =>
  [
    `VM ${vm.name} (vmid ${vm.ref.vmid}) on node ${vm.ref.node}`,
    `Status: ${vm.status}`,
    `Lock: ${vm.lock ?? "none"}`,
    `CPU: ${fmtCpu(vm)} cores`,
    `Memory: ${fmtMem(vm.memory.used)} used of ${fmtMem(vm.memory.max)}`,
    `Disk: ${vm.disk.used === null ? "usage not reported" : `${fmtMem(vm.disk.used)} used`} of ${fmtMem(vm.disk.max)}`,
    `Uptime: ${fmtUptime(vm.uptimeSec)}`,
    ...(vm.configDigest ? [`Config digest: ${vm.configDigest}`] : []),
    `Observed: ${vm.observedAt.toISOString()}`,
  ].join("\n");

const locatorOf = (id: string): string => `live:${id}`;
const vmId = (vm: Vm): string => `vm/${vm.ref.node}/${vm.ref.vmid}`;
const nodeId = (n: HvNode): string => `node/${n.name}`;

export const createHypervisorSource = (
  hypervisor: HypervisorPort,
  options: HypervisorSourceOptions = {},
): ContextSourcePort => {
  const clock = options.clock ?? (() => new Date());
  const base = options.uiBaseUrl ? options.uiBaseUrl.replace(/\/+$/, "") : null;

  const urlFor = (id: string): string | null => {
    if (!base) return null;
    const vm = /^vm\/[^/]+\/(\d+)$/.exec(id);
    return vm ? `${base}/vms/${vm[1]}` : `${base}/`;
  };

  /** Bounds a hypervisor call by the deadline and maps its failures to the port's two codes. */
  const within = async <T>(deadline: Date, p: Promise<T>): Promise<T> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new PortError("Unreachable", "live source passed its deadline")),
        Math.max(0, deadline.getTime() - Date.now()),
      );
    });
    try {
      return await Promise.race([p, late]);
    } catch (err) {
      if (isPortError(err, "Unreachable") || isPortError(err, "NotFound")) throw err;
      throw new PortError("Unreachable", "hypervisor read failed", { cause: err });
    } finally {
      clearTimeout(timer);
    }
  };

  const item = (id: string, title: string, content: string): SourceItem => {
    const now = clock();
    return {
      id,
      title,
      content,
      ref: { locator: locatorOf(id), version: now.toISOString(), url: urlFor(id) },
      updatedAt: now,
      kind: "live",
    };
  };

  const inventoryItem = (nodes: HvNode[], vms: Vm[]): SourceItem => {
    const online = nodes.filter((n) => n.status === "online").length;
    const lines = [
      `Inventory: ${vms.length} VMs on ${nodes.length} nodes (${online} online)`,
      ...nodes.map((n) => `node ${n.name}: ${n.status}`),
      "VMs:",
      ...vms.map(vmRow),
    ];
    return item("inventory", "VM inventory", lines.join("\n"));
  };

  const nodeItem = (node: HvNode, vms: Vm[]): SourceItem => {
    const mine = vms.filter((v) => v.ref.node === node.name);
    const lines = [`Node ${node.name}: ${node.status}`, `${mine.length} VMs:`, ...mine.map(vmRow)];
    return item(nodeId(node), `Node ${node.name}`, lines.join("\n"));
  };

  const readInventory = async (deadline: Date) => {
    const [nodes, vms] = await within(
      deadline,
      Promise.all([hypervisor.listNodes(), hypervisor.listVms()]),
    );
    return { nodes, vms };
  };

  return {
    name: options.name ?? "hypervisor",
    capabilities: () => CAPABILITIES,

    async search(query, deadline): Promise<SourceHit[]> {
      const q = wordsOf(query);
      const { nodes, vms } = await readInventory(deadline);
      const hits: Omit<SourceHit, "rank">[] = [];
      if (q.some((w) => INVENTORY_WORDS.has(w))) {
        hits.push({
          id: "inventory",
          title: "VM inventory",
          snippet: `${vms.length} VMs on ${nodes.length} nodes`,
        });
      }
      const byScore = <T extends { score: number; key: string }>(a: T, b: T) =>
        b.score - a.score || a.key.localeCompare(b.key);
      // A whole-name mention beats partial word overlap: "demo-db" must not pull in every demo-*.
      const strongest = <T extends { score: number }>(xs: T[]): T[] => {
        const hit = xs.filter((x) => x.score > 0);
        return hit.some((x) => x.score >= 10) ? hit.filter((x) => x.score >= 10) : hit;
      };
      for (const { n } of strongest(
        nodes.map((n) => ({ n, score: nameScore(q, n.name), key: n.name })),
      ).sort(byScore)) {
        hits.push({ id: nodeId(n), title: `Node ${n.name}`, snippet: `status ${n.status}` });
      }
      for (const { v } of strongest(
        vms.map((v) => ({
          v,
          score: Math.max(nameScore(q, v.name), q.includes(String(v.ref.vmid)) ? 10 : 0),
          key: String(v.ref.vmid).padStart(12, "0"),
        })),
      ).sort(byScore)) {
        hits.push({
          id: vmId(v),
          title: `VM ${v.name}`,
          snippet: `vmid ${v.ref.vmid} on ${v.ref.node}, ${v.status}`,
        });
      }
      return hits.map((h, i) => ({ ...h, rank: i + 1 }));
    },

    async fetch(id, deadline): Promise<SourceItem | null> {
      if (id === "inventory") {
        const { nodes, vms } = await readInventory(deadline);
        return inventoryItem(nodes, vms);
      }
      const vmMatch = /^vm\/([^/]+)\/(\d+)$/.exec(id);
      if (vmMatch) {
        try {
          const vm = await within(
            deadline,
            hypervisor.getVm({ node: vmMatch[1] as string, vmid: Number(vmMatch[2]) }),
          );
          return vm ? item(id, `VM ${vm.name}`, vmSheet(vm)) : null;
        } catch (err) {
          if (isPortError(err, "NotFound")) return null;
          throw err;
        }
      }
      const nodeMatch = /^node\/(.+)$/.exec(id);
      if (nodeMatch) {
        const { nodes, vms } = await readInventory(deadline);
        const node = nodes.find((n) => n.name === nodeMatch[1]);
        return node ? nodeItem(node, vms) : null;
      }
      return null;
    },

    async currentVersion(ref: SourceRef, deadline): Promise<CurrentVersion> {
      // A live read is always current: its version is "now", so it is never stale. The only
      // other answer is that the thing no longer exists.
      try {
        const id = ref.locator.replace(/^live:/, "");
        if (id === "inventory") return { known: true, version: ref.version };
        const found = await this.fetch(id, deadline);
        return found ? { known: true, version: ref.version } : { known: false, reason: "gone" };
      } catch {
        return { known: false, reason: "unreachable" };
      }
    },
  };
};
