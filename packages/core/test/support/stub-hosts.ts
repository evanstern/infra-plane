// Fixtures for the host hygiene tests (spec 048): facts, a scriptable host-facts port, and an
// inventory with the VMs the facts are placed on. Core tests cannot import an adapter package.
import type { HostFacts } from "@infra-plane/contracts";
import type { HostErrorWord } from "../../src/ports/host-facts.js";
import { HostFactsError, type HostFactsPort, type HostTarget } from "../../src/ports/host-facts.js";

export const FP_A = "SHA256:RZPTdX1bx+xZ96iymsjY7LZR62Gn6SXy2kJX7bxgG8Q";
export const FP_B = "SHA256:abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOP";

export const factsOf = (
  entity: string,
  collectedAt: Date,
  over: Partial<HostFacts> = {},
): HostFacts => ({
  entity,
  collectedAt: collectedAt.toISOString(),
  os: { family: "ubuntu", version: "22.04", name: "Ubuntu 22.04.4 LTS" },
  packageManager: "apt",
  updates: { pending: 0, security: 0, items: [], truncated: false },
  reboot: { required: false, reason: null },
  accounts: [{ name: "root", uid: 0, shell: "/bin/bash", passwordSet: false }],
  keys: [
    {
      fingerprint: FP_A,
      type: "ssh-ed25519",
      comment: "admin@example.internal",
      accounts: ["root"],
    },
  ],
  unreadable: [],
  ...over,
});

export interface StubHosts extends HostFactsPort {
  /** What each entity reports; a word makes the collection fail. */
  readonly script: Map<string, HostFacts | HostErrorWord | "hang">;
  /** The most collections that were in flight at once. */
  readonly peak: () => number;
  readonly collected: string[];
  /** The deadline each collection was given. */
  readonly deadlines: Map<string, Date>;
}

export const createStubHosts = (
  entities: readonly string[],
  clock: () => Date,
  delayMs = 0,
): StubHosts => {
  const script = new Map<string, HostFacts | HostErrorWord | "hang">();
  const collected: string[] = [];
  const deadlines = new Map<string, Date>();
  let inFlight = 0;
  let peak = 0;
  return {
    kind: "stub",
    script,
    collected,
    deadlines,
    peak: () => peak,
    targets: () => entities.map((entity) => ({ entity })),
    async collect(target: HostTarget, deadline: Date): Promise<HostFacts> {
      collected.push(target.entity);
      deadlines.set(target.entity, deadline);
      inFlight++;
      peak = Math.max(peak, inFlight);
      try {
        if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
        const what = script.get(target.entity) ?? factsOf(target.entity, clock());
        if (what === "hang") await new Promise(() => undefined);
        if (typeof what === "string")
          throw new HostFactsError(what as HostErrorWord, `stub: ${what}`);
        return structuredClone({ ...(what as HostFacts), collectedAt: clock().toISOString() });
      } finally {
        inFlight--;
      }
    },
  };
};

/** An inventory snapshot with VMs 9001..9004 named demo-web, demo-db, demo-ci, demo-off, and node pve-example. */
export const stubInventory = (vmids: readonly number[] = [9001, 9002, 9003, 9004]) => ({
  snapshot: () =>
    ({
      nodes: [{ id: "node/pve-example", name: "pve-example", status: "online" }],
      vms: vmids.map((vmid) => ({
        ref: { node: "pve-example", vmid },
        name: ["demo-web", "demo-db", "demo-ci", "demo-off"][vmid - 9001] ?? `vm-${vmid}`,
      })),
      confirmedAt: new Date(),
      stale: false,
    }) as never,
});
