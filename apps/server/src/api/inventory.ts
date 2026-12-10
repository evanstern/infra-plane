// Live inventory (T048, R8). Operator session only; mounted under /api.
//
// GET /api/inventory         → 200 InventoryJson
// GET /api/inventory/events  → SSE: `snapshot` first, then `change` with the full new snapshot;
//                              a comment heartbeat every 15 s keeps proxies from closing it.
// The read is audited as `inventory.read`; a stream open is audited once as `inventory.watch`
// (never per message).
import type { DeepReadonly, Inventory, InventoryVm } from "@infra-plane/contracts";
import type { InventorySnapshot, Vm } from "@infra-plane/core";
import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { operatorActor } from "../auth/session.js";
import type { AppEnv, AppServices } from "../env.js";
import { HEARTBEAT_MS } from "./sse.js";

export { HEARTBEAT_MS };

/** A read older than this is refreshed before it is served (the active poll interval). */
const FRESH_MS = 5_000;

export type VmJson = DeepReadonly<InventoryVm>;
export type InventoryJson = DeepReadonly<Inventory>;

export const vmJson = (vm: Vm) =>
  ({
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
  }) satisfies VmJson;

export const inventoryJson = (s: InventorySnapshot) =>
  ({
    nodes: s.nodes,
    vms: s.vms.map(vmJson),
    confirmedAt: s.confirmedAt ? s.confirmedAt.toISOString() : null,
    stale: s.stale,
  }) satisfies InventoryJson;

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
