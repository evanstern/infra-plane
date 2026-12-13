// Workload-runtime reads (spec 044, contracts/surfaces.md). Operator session only; mounted under
// /api. Every route answers "not found" when no runtime host is configured (FR-014).
//
// GET /api/runtime/hosts                                      → RuntimeHostState[]   (runtime.hosts)
// GET /api/runtime/hosts/:host/stacks/:stack                  → StackDetail          (runtime.stack)
// GET /api/runtime/hosts/:host/workloads/:id/logs?tail&since&q → LogPage             (runtime.logs)
// GET /api/runtime/hosts/:host/workloads/:id/logs/stream      → SSE `line` events    (runtime.logs_follow)
//
// Each call is audited once by `audited`; a stream open is audited once, never per line. The
// stream ends when the client disconnects (the adapter's follow is aborted).

import { logQuerySchema, type WorkloadLogEndFrame } from "@infra-plane/contracts";
import {
  createRuntimeLogs,
  logLineJson,
  logPageJson,
  type RuntimeLogLine,
  readStack,
  runtimeHostJson,
} from "@infra-plane/core";
import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { allowOf } from "../auth/authorize.js";
import type { ApiEnv } from "../env.js";
import { notFound } from "../errors.js";
import { audited } from "./audited.js";
import { parseInput } from "./input.js";
import { HEARTBEAT_MS } from "./sse.js";

const filterByKey = async <T>(
  items: readonly T[],
  keyOf: (t: T) => string,
  allow: (k: string) => Promise<boolean>,
): Promise<T[]> => {
  const out: T[] = [];
  for (const i of items) if (await allow(keyOf(i))) out.push(i);
  return out;
};

export const runtimeRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();

  r.use("*", async (c, next) => {
    if (!c.get("services").runtime) return notFound(c);
    await next();
  });

  r.get("/hosts", (c) =>
    audited(c, "runtime.hosts", {}, async () => {
      const runtime = c.get("services").runtime;
      const hosts = (runtime?.hosts() ?? []).map(runtimeHostJson);
      // A host is read through the VM it runs on, else as itself; its stacks one by one (spec 113 D9c).
      const allow = allowOf(c);
      const visible = [];
      for (const h of hosts) {
        const hostKey = h.vmid === null ? `host:${h.name}` : `vm:${h.vmid}`;
        const stacks = await filterByKey(h.stacks, (s) => `stack:${h.name}/${s.name}`, allow);
        if (stacks.length > 0 || (await allow(hostKey))) {
          visible.push((await allow(hostKey)) ? h : { ...h, stacks });
        }
      }
      return c.json(visible);
    }),
  );

  r.get("/hosts/:host/stacks/:stack", (c) => {
    const host = c.req.param("host");
    const stack = c.req.param("stack");
    return audited(c, "runtime.stack", { target: { host, stack } }, async () => {
      const runtime = c.get("services").runtime;
      if (!runtime) return notFound(c);
      return c.json(readStack(runtime, host, stack));
    });
  });

  r.get("/hosts/:host/workloads/:id/logs", (c) => {
    const host = c.req.param("host");
    const id = c.req.param("id");
    const q = c.req.query();
    return audited(c, "runtime.logs", { target: { host, workloadId: id }, args: q }, async () => {
      const runtime = c.get("services").runtime;
      if (!runtime) return notFound(c);
      const query = parseInput(logQuerySchema, q);
      const page = await createRuntimeLogs(runtime).read(host, id, {
        ...(query.tail !== undefined ? { tail: query.tail } : {}),
        ...(query.since !== undefined ? { since: new Date(query.since) } : {}),
        ...(query.q !== undefined ? { q: query.q } : {}),
      });
      return c.json(logPageJson(page));
    });
  });

  r.get("/hosts/:host/workloads/:id/logs/stream", async (c) => {
    const host = c.req.param("host");
    const id = c.req.param("id");
    const runtime = c.get("services").runtime;
    if (!runtime) return notFound(c);
    const controller = new AbortController();
    // Audit the open once; an unknown host or a host that cannot follow is refused before the stream.
    const held: { follow: AsyncIterable<RuntimeLogLine> | null } = { follow: null };
    const opened = await audited(
      c,
      "runtime.logs_follow",
      { target: { host, workloadId: id } },
      async () => {
        held.follow = createRuntimeLogs(runtime).follow(host, id, { signal: controller.signal });
        return c.body(null, 204);
      },
    );
    const source = held.follow;
    if (opened.status !== 204 || source === null) return opened;
    return streamSSE(c, async (stream) => {
      stream.onAbort(() => controller.abort());
      const heartbeat = setInterval(() => {
        void stream.write(": heartbeat\n\n").catch(() => {});
      }, HEARTBEAT_MS);
      try {
        for await (const line of source) {
          if (stream.aborted) break;
          await stream.writeSSE({ event: "line", data: JSON.stringify(logLineJson(line)) });
        }
        if (!stream.aborted) {
          const frame: WorkloadLogEndFrame = {};
          await stream.writeSSE({ event: "end", data: JSON.stringify(frame) });
        }
      } catch (err) {
        if (!stream.aborted) {
          const code =
            err && typeof err === "object" && "code" in err
              ? String((err as { code: unknown }).code)
              : "internal";
          const frame: WorkloadLogEndFrame = { code };
          await stream.writeSSE({ event: "error", data: JSON.stringify(frame) });
        }
      } finally {
        clearInterval(heartbeat);
        controller.abort();
      }
    });
  });

  return r;
};
