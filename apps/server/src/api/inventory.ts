// Live inventory (T048, R8). Operator session only; mounted under /api.
//
// GET /api/inventory         → 200 InventoryJson
// GET /api/inventory/events  → SSE: `snapshot` first, then `change` with the full new snapshot;
//                              a comment heartbeat every 15 s keeps proxies from closing it.
// The read is audited as `inventory.read`; a stream open is audited once as `inventory.watch`
// (never per message).
import type { HvNode, InventorySnapshot, Vm } from "@infra-plane/core";
import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { operatorActor } from "../auth/session.js";
import type { AppEnv, AppServices } from "../env.js";

/** Heartbeat comment interval for the event stream. */
export const HEARTBEAT_MS = 15_000;
/** A read older than this is refreshed before it is served (the active poll interval). */
const FRESH_MS = 5_000;

export interface VmJson {
  readonly node: string;
  readonly vmid: number;
  readonly name: string;
  readonly status: Vm["status"];
  readonly lock: string | null;
  readonly cpu: Vm["cpu"];
  readonly memory: Vm["memory"];
  readonly disk: Vm["disk"];
  readonly uptimeSec: number;
  readonly observedAt: string;
}

export interface InventoryJson {
  readonly nodes: readonly HvNode[];
  readonly vms: readonly VmJson[];
  readonly confirmedAt: string | null;
  readonly stale: boolean;
}

export const vmJson = (vm: Vm): VmJson => ({
  node: vm.ref.node,
  vmid: vm.ref.vmid,
  name: vm.name,
  status: vm.status,
  lock: vm.lock,
  cpu: vm.cpu,
  memory: vm.memory,
  disk: vm.disk,
  uptimeSec: vm.uptimeSec,
  observedAt: vm.observedAt.toISOString(),
});

export const inventoryJson = (s: InventorySnapshot): InventoryJson => ({
  nodes: s.nodes,
  vms: s.vms.map(vmJson),
  confirmedAt: s.confirmedAt ? s.confirmedAt.toISOString() : null,
  stale: s.stale,
});

/** Starts the shared poll on first use and returns a snapshot no older than one active interval. */
export const currentInventory = async (services: AppServices): Promise<InventorySnapshot> => {
  const { inventory, clock } = services;
  inventory.start();
  const at = inventory.snapshot().confirmedAt;
  if (at === null || clock().getTime() - at.getTime() > FRESH_MS) await inventory.refreshNow();
  return inventory.snapshot();
};

export const inventoryRoutes = (): Hono<AppEnv> => {
  const r = new Hono<AppEnv>();

  r.get("/", async (c) => {
    const services = c.get("services");
    const snapshot = await currentInventory(services);
    await services.audit.record({
      actor: operatorActor(c.get("session")),
      surface: "ui",
      tool: "inventory.read",
      outcome: "succeeded",
    });
    return c.json(inventoryJson(snapshot));
  });

  r.get("/events", async (c) => {
    const services = c.get("services");
    const snapshot = await currentInventory(services);
    await services.audit.record({
      actor: operatorActor(c.get("session")),
      surface: "ui",
      tool: "inventory.watch",
      outcome: "succeeded",
    });
    return streamSSE(c, async (stream) => {
      // Writes are chained so events reach the client in order.
      let chain: Promise<unknown> = Promise.resolve();
      const send = (event: string, data: unknown) => {
        chain = chain
          .then(() => stream.writeSSE({ event, data: JSON.stringify(data) }))
          .catch(() => {});
      };
      send("snapshot", inventoryJson(snapshot));
      const off = services.inventory.subscribe((e) => send("change", inventoryJson(e.snapshot)));
      const heartbeat = setInterval(() => {
        chain = chain.then(() => stream.write(": heartbeat\n\n")).catch(() => {});
      }, HEARTBEAT_MS);
      await new Promise<void>((resolve) => {
        stream.onAbort(resolve);
      });
      clearInterval(heartbeat);
      off();
    });
  });

  return r;
};
