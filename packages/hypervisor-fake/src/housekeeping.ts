// Fake host-housekeeping port (spec 110): one node with pending updates (one security), a healthy
// SSD, an SSD at 85 percent wearout and the node firewall off. Every timestamp comes from the
// injected clock. A refresh of the package lists changes the pending list. For the demo and tests;
// `control` lets a test change what the host says or make it fail.
import {
  type HostHousekeepingPort,
  type HousekeepingCapabilities,
  type HousekeepingDisk,
  type HousekeepingFirewall,
  type PendingUpdate,
  PortError,
  type TaskRef,
  type TaskState,
} from "@infra-plane/core";

export interface FakeHousekeepingOptions {
  readonly clock: () => Date;
  readonly instance?: string;
  /** The node name; default `node-a`. */
  readonly node?: string;
}

export type FakeDiskSeed = Omit<HousekeepingDisk, "at">;

export interface FakeHousekeepingControl {
  setUpdates(packages: readonly PendingUpdate[]): void;
  setDisks(disks: readonly FakeDiskSeed[]): void;
  setFirewall(firewall: { cluster: boolean | null; node: boolean | null }): void;
  /** Every read and the refresh throw this code until cleared with `null`. */
  failWith(code: "Unreachable" | "Forbidden" | null): void;
  /** The pending-updates read alone is refused (`Forbidden`) with this message until cleared with `null`. */
  refuseUpdates(message: string | null): void;
  /** How many times the package lists were refreshed. */
  readonly refreshes: number;
}

export type FakeHousekeeping = HostHousekeepingPort & { readonly control: FakeHousekeepingControl };

const CAPABILITIES: HousekeepingCapabilities = {
  updates: true,
  disks: true,
  firewall: true,
  refreshUpdates: true,
};

export const demoUpdates = (): PendingUpdate[] => [
  { name: "libssl3", currentVersion: "3.0.11-1", newVersion: "3.0.13-1", security: true },
  { name: "pve-manager", currentVersion: "9.0.3", newVersion: "9.0.5", security: false },
  { name: "tzdata", currentVersion: "2024a-1", newVersion: "2024b-1", security: false },
];

export const demoDisks = (): FakeDiskSeed[] => [
  {
    device: "/dev/sda",
    model: "Example SSD A",
    kind: "ssd",
    sizeBytes: 500_000_000_000,
    smart: "passed",
    wearoutPct: 12,
  },
  {
    device: "/dev/sdb",
    model: "Example SSD B",
    kind: "ssd",
    sizeBytes: 250_000_000_000,
    smart: "passed",
    wearoutPct: 85,
  },
];

export const createFakeHousekeeping = (opts: FakeHousekeepingOptions): FakeHousekeeping => {
  const clock = opts.clock;
  const node = opts.node ?? "node-a";
  let updates: PendingUpdate[] = demoUpdates();
  let disks: FakeDiskSeed[] = demoDisks();
  let firewall = { cluster: true as boolean | null, node: false as boolean | null };
  let failing: "Unreachable" | "Forbidden" | null = null;
  let refusedUpdates: string | null = null;
  let refreshes = 0;
  const refreshed = new Set<TaskRef>();

  const guard = (n: string | null, deadline: Date | null): void => {
    if (failing !== null) throw new PortError(failing, `the fake host answers ${failing}`);
    if (deadline !== null && deadline.getTime() <= clock().getTime()) {
      throw new PortError("Unreachable", "the read deadline has passed");
    }
    if (n !== null && n !== node) throw new PortError("NotFound", `no such node: ${n}`);
  };

  return {
    instance: opts.instance ?? "fake",
    kind: "fake",
    capabilities: () => CAPABILITIES,

    async listNodes(deadline) {
      guard(null, deadline);
      return [node];
    },
    async pendingUpdates(n, deadline) {
      guard(n, deadline);
      if (refusedUpdates !== null) throw new PortError("Forbidden", refusedUpdates);
      return {
        packages: [...updates].sort((a, b) => a.name.localeCompare(b.name)),
        at: clock(),
      };
    },
    async disks(n, deadline) {
      guard(n, deadline);
      return disks.map((d) => ({ ...d, at: clock() }));
    },
    async firewall(n, deadline): Promise<HousekeepingFirewall> {
      guard(n, deadline);
      return { ...firewall, at: clock() };
    },
    async refreshUpdates(n) {
      guard(n, null);
      refreshes += 1;
      // A refresh finds one newer package, so the list visibly changes.
      if (!updates.some((u) => u.name === "fake-refreshed")) {
        updates = [
          ...updates,
          { name: "fake-refreshed", currentVersion: "1.0", newVersion: "1.1", security: false },
        ];
      }
      const task = `fake-apt-update:${n}:${refreshes}`;
      refreshed.add(task);
      return task;
    },
    async taskStatus(task): Promise<TaskState> {
      if (!refreshed.has(task)) throw new PortError("NotFound", "unknown task");
      return { status: "ok", exitMessage: null };
    },

    control: {
      setUpdates: (p) => {
        updates = [...p];
      },
      setDisks: (d) => {
        disks = [...d];
      },
      setFirewall: (f) => {
        firewall = { ...f };
      },
      failWith: (c) => {
        failing = c;
      },
      refuseUpdates: (message) => {
        refusedUpdates = message;
      },
      get refreshes() {
        return refreshes;
      },
    },
  };
};
