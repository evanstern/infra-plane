// Wire views of the workload runtime (spec 044) served identically by the HTTP API and the MCP
// tools: plain functions from the core's read models to the contract view types.
import type {
  LogPage,
  RuntimeHostState,
  RuntimeLogLineView,
  StackDetail,
  WorkloadView,
} from "@infra-plane/contracts";
import { GateError } from "../domain/plan.js";
import type { RuntimeLogLine, Workload } from "../ports/workload-runtime.js";
import type {
  RuntimeHostSnapshot,
  RuntimeInventoryService,
  RuntimeStackDetail,
} from "./runtime-inventory.js";
import type { RuntimeLogPage } from "./runtime-logs.js";

const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);

export const workloadJson = (w: Workload): WorkloadView => ({
  host: w.host,
  stack: w.stack,
  id: w.id,
  name: w.name,
  ...(w.unit !== undefined ? { unit: w.unit } : {}),
  image: w.image ? { ref: w.image.ref, digest: w.image.digest } : null,
  state: w.state,
  health: w.health,
  startedAt: iso(w.startedAt),
  restartCount: w.restartCount,
  observedAt: w.observedAt.toISOString(),
});

export const runtimeHostJson = (h: RuntimeHostSnapshot): RuntimeHostState => ({
  name: h.name,
  kind: h.kind,
  vmid: h.vmid,
  capabilities: { ...h.capabilities },
  reachable: h.reachable,
  readAt: iso(h.readAt),
  error: h.error,
  stacks: h.stacks.map((s) => ({ ...s })),
});

export const stackDetailJson = (s: RuntimeStackDetail): StackDetail => ({
  host: s.host,
  name: s.name,
  vmid: s.vmid,
  reachable: s.reachable,
  readAt: iso(s.readAt),
  error: s.error,
  workloads: s.workloads.map(workloadJson),
  ...(s.volumes
    ? { volumes: s.volumes.map((v) => ({ ...v, mounts: v.mounts.map((m) => ({ ...m })) })) }
    : {}),
  ...(s.networks
    ? { networks: s.networks.map((n) => ({ ...n, workloadIds: [...n.workloadIds] })) }
    : {}),
});

export const logLineJson = (l: RuntimeLogLine): RuntimeLogLineView => ({
  at: iso(l.at),
  workloadId: l.workloadId,
  stream: l.stream,
  text: l.text,
});

export const logPageJson = (p: RuntimeLogPage): LogPage => ({
  lines: p.lines.map(logLineJson),
  truncated: p.truncated,
  searchedLines: p.searchedLines,
});

/** The stack read both surfaces serve; refuses an unknown host or stack with a registry code. */
export const readStack = (
  runtime: Pick<RuntimeInventoryService, "host" | "stack">,
  host: string,
  stack: string,
): StackDetail => {
  if (runtime.host(host) === null) {
    throw new GateError("runtime.host_not_found", `Runtime host "${host}" is not configured.`);
  }
  const detail = runtime.stack(host, stack);
  if (detail === null)
    throw new GateError("not-found", `Stack "${stack}" was not found on "${host}".`);
  return stackDetailJson(detail);
};
