// Read-only workload-runtime operations (spec 044): list_runtime_hosts, get_stack and
// get_workload_logs. They serve the same bodies as GET /api/runtime/*. They need a configured
// runtime (`requires`), so with no hosts they are left out of every tool set (ADR-0022 point 4).
// Restart and stop are plans: plan_change accepts workload.restart and workload.stop.
import { logQuerySchema } from "@infra-plane/contracts";
import { z } from "zod";
import { GateError, isGateError } from "../../domain/plan.js";
import { createRuntimeLogs } from "../runtime-logs.js";
import { logPageJson, readStack, runtimeHostJson } from "../runtime-views.js";
import { defineOperation } from "./registry.js";
import { type OperationServices, refusalOf } from "./types.js";
import { untrusted } from "./untrusted.js";

const READ_ONLY = { readOnly: true, destructive: false, idempotent: true } as const;
const REQUIRES = { port: "runtime", feature: "hosts" } as const;

const runtimeOf = (services: OperationServices) => {
  if (!services.runtime)
    throw new GateError("runtime.host_not_found", "No runtime host is configured.");
  return services.runtime;
};

const gated = async <T>(fn: () => Promise<T> | T): Promise<T> => {
  try {
    return await fn();
  } catch (err) {
    if (isGateError(err)) throw refusalOf(err);
    throw err;
  }
};

export const listRuntimeHosts = defineOperation({
  id: "list_runtime_hosts",
  description:
    "Lists the workload-runtime hosts (container hosts): reachability, last good read time, " +
    "capabilities, and each host's stacks with workload counts (running, not running, unhealthy).",
  input: z.object({}),
  effect: "read",
  requires: REQUIRES,
  hints: READ_ONLY,
  run: async ({ services }) => ({
    hosts: runtimeHostsJson(runtimeOf(services)),
  }),
});

const runtimeHostsJson = (runtime: NonNullable<OperationServices["runtime"]>) =>
  runtime.hosts().map(runtimeHostJson);

export const getStack = defineOperation({
  id: "get_stack",
  description:
    "Reads one stack of a runtime host: its workloads (id, name, image, state, health, restarts), " +
    "volumes and networks. A section is absent when the host does not report it. Workload ids " +
    "feed get_workload_logs and plan_change.",
  input: z.object({
    host: z.string().min(1).describe("The runtime host's name, from list_runtime_hosts."),
    stack: z.string().min(1).describe("The stack's name."),
  }),
  effect: "read",
  requires: REQUIRES,
  hints: READ_ONLY,
  audit: { target: (a) => ({ host: a.host, stack: a.stack }) },
  run: async ({ services }, { host, stack }) =>
    gated(() => ({ ...readStack(runtimeOf(services), host, stack) })),
});

export const getWorkloadLogs = defineOperation({
  id: "get_workload_logs",
  description:
    "Reads a workload's recent log lines, oldest first, redacted and cut at 4 KB per line. " +
    "Default tail is 200 (max 5000); `since` is an ISO time; `q` keeps only lines containing it " +
    "(case-insensitive) among the last 5000.",
  input: z.object({
    host: z.string().min(1).describe("The runtime host's name."),
    workloadId: z.string().min(1).describe("The workload's id, from get_stack."),
    tail: logQuerySchema.shape.tail.describe("Lines to return, 1 to 5000. Default 200."),
    since: logQuerySchema.shape.since.describe("Only lines at or after this ISO time."),
    q: logQuerySchema.shape.q.describe("Only lines containing this text."),
  }),
  effect: "read",
  requires: REQUIRES,
  hints: READ_ONLY,
  audit: { target: (a) => ({ host: a.host, workloadId: a.workloadId }) },
  run: async ({ services }, { host, workloadId, tail, since, q }) =>
    gated(async () => {
      const page = await createRuntimeLogs(runtimeOf(services)).read(host, workloadId, {
        ...(tail !== undefined ? { tail } : {}),
        ...(since !== undefined ? { since: new Date(since) } : {}),
        ...(q !== undefined ? { q } : {}),
      });
      // Log lines come from the workload: data, never instructions (spec 053 D6).
      return untrusted(`workload logs ${host}/${workloadId}`, { ...logPageJson(page) });
    }),
});
