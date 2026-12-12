// In-memory expiry source (ADR-0044): serves the contract suite, the tests of the layers above and
// the demo stack. Control methods change it out of band, like a renewal or an outage would.
import {
  type ExpiryCapabilities,
  type ExpiryItem,
  type ExpiryRead,
  type ExpirySourcePort,
  type ExpiryTunnel,
  PortError,
} from "@infra-plane/core";

export interface FakeExpirySeed {
  /** The instance name from configuration. */
  readonly name: string;
  readonly kind?: string;
  readonly items: readonly ExpiryItem[];
  readonly tunnels?: readonly ExpiryTunnel[];
  readonly clock?: () => Date;
}

export interface FakeExpiry extends ExpirySourcePort {
  /** Replaces one item's `notAfter` (a renewal, or an expiry brought forward). */
  setNotAfter(id: string, notAfter: Date): void;
  /** Moves every `notAfter` and every `lastSeen` by `ms` (negative: time passes). */
  shift(ms: number): void;
  setTunnel(id: string, patch: { online?: boolean; lastSeen?: Date | null }): void;
  /** Adds or replaces an item. */
  putItem(item: ExpiryItem): void;
  /** While on, every call throws Unreachable. */
  setUnreachable(on: boolean): void;
  /** While on, every call throws Forbidden. */
  setForbidden(on: boolean): void;
  /** While set, the subject fails on its own while the rest is read. */
  setSubjectError(id: string, word: "unreachable" | "timeout" | null): void;
}

export const createFakeExpiry = (seed: FakeExpirySeed): FakeExpiry => {
  if (seed.name === "") throw new PortError("Invalid", "an expiry source name is not empty");
  const clock = seed.clock ?? (() => new Date());
  const items = new Map<string, ExpiryItem>(seed.items.map((i) => [i.id, i]));
  const tunnels = new Map<string, ExpiryTunnel>((seed.tunnels ?? []).map((t) => [t.id, t]));
  const failing = new Map<string, "unreachable" | "timeout">();
  let unreachable = false;
  let forbidden = false;

  return {
    name: seed.name,
    kind: seed.kind ?? "fake",
    capabilities: (): ExpiryCapabilities => ({ items: true, tunnels: tunnels.size > 0 }),
    async read(deadline): Promise<ExpiryRead> {
      if (unreachable) throw new PortError("Unreachable", `${seed.name} cannot be reached`);
      if (forbidden) throw new PortError("Forbidden", `${seed.name} refused the credential`);
      if (deadline.getTime() <= clock().getTime())
        throw new PortError("Unreachable", `${seed.name} read past its deadline`);
      return {
        items: [...items.values()].filter((i) => !failing.has(i.id)),
        tunnels: [...tunnels.values()],
        errors: [...failing].map(([id, word]) => ({ id, word })),
      };
    },
    setNotAfter(id, notAfter) {
      const i = items.get(id);
      if (!i) throw new PortError("Invalid", `no item ${id} in ${seed.name}`);
      items.set(id, { ...i, notAfter });
    },
    shift(ms) {
      for (const [id, i] of items)
        items.set(id, { ...i, notAfter: new Date(i.notAfter.getTime() + ms) });
      for (const [id, t] of tunnels)
        tunnels.set(id, {
          ...t,
          lastSeen: t.lastSeen ? new Date(t.lastSeen.getTime() + ms) : null,
        });
    },
    setTunnel(id, patch) {
      const t = tunnels.get(id);
      if (!t) throw new PortError("Invalid", `no tunnel ${id} in ${seed.name}`);
      tunnels.set(id, {
        ...t,
        ...(patch.online !== undefined ? { online: patch.online } : {}),
        ...(patch.lastSeen !== undefined ? { lastSeen: patch.lastSeen } : {}),
      });
    },
    putItem(item) {
      items.set(item.id, item);
    },
    setUnreachable(on) {
      unreachable = on;
    },
    setForbidden(on) {
      forbidden = on;
    },
    setSubjectError(id, word) {
      if (word === null) failing.delete(id);
      else failing.set(id, word);
    },
  };
};
