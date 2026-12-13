// Live inventory (T048, R8). Operator session only; mounted under /api.
//
// GET /api/inventory         → 200 InventoryJson
// GET /api/inventory/events  → SSE: `snapshot` first, then `change` with the full new snapshot;
//                              a comment heartbeat every 15 s keeps proxies from closing it.
// The read is audited as `inventory.read`; a stream open is audited once as `inventory.watch`
// (never per message).
import type { DeepReadonly, Inventory } from "@infra-plane/contracts";
import {
  currentInventory,
  filterNodes,
  filterVms,
  type InventorySnapshot,
  vmJson,
} from "@infra-plane/core";
import { type Context, Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { allowOf } from "../auth/authorize.js";
import { operatorActor } from "../auth/session.js";
import type { ApiEnv } from "../env.js";
import { HEARTBEAT_MS } from "./sse.js";

export { HEARTBEAT_MS };

export type InventoryJson = DeepReadonly<Inventory>;

/** The inventory cut to what the caller may read (spec 113 D9c); a no-op under `legacy`. */
const scoped = async (c: Context<ApiEnv>, json: InventoryJson): Promise<InventoryJson> => ({
  ...json,
  nodes: await filterNodes(json.nodes, allowOf(c)),
  vms: await filterVms(json.vms, allowOf(c)),
});

export const inventoryJson = (s: InventorySnapshot) =>
  ({
    nodes: s.nodes,
    vms: s.vms.map(vmJson),
    confirmedAt: s.confirmedAt ? s.confirmedAt.toISOString() : null,
    stale: s.stale,
  }) satisfies InventoryJson;

export const inventoryRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();

  r.get("/", async (c) => {
    const services = c.get("services");
    const snapshot = await currentInventory(services);
    await services.audit.record({
      actor: operatorActor(c.get("session")),
      surface: "ui",
      kind: "read",
      tool: "inventory.read",
      outcome: "succeeded",
    });
    return c.json(await scoped(c, inventoryJson(snapshot)));
  });

  r.get("/events", async (c) => {
    const services = c.get("services");
    const snapshot = await currentInventory(services);
    await services.audit.record({
      actor: operatorActor(c.get("session")),
      surface: "ui",
      kind: "read",
      tool: "inventory.watch",
      outcome: "succeeded",
    });
    return streamSSE(c, async (stream) => {
      // Writes are chained so events reach the client in order.
      let chain: Promise<unknown> = Promise.resolve();
      const send = (event: string, data: Promise<unknown>) => {
        chain = chain
          .then(async () => stream.writeSSE({ event, data: JSON.stringify(await data) }))
          .catch(() => {});
      };
      send("snapshot", scoped(c, inventoryJson(snapshot)));
      const off = services.inventory.subscribe((e) =>
        send("change", scoped(c, inventoryJson(e.snapshot))),
      );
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
