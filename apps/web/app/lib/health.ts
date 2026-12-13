// The Health report and tab (spec 045): entity words and addresses, grouping and filtering of
// checks, the three host numbers, and the loaders the report and the tabs share. Pure helpers plus
// two small loaders; no React. Loaders live here, not in route modules (route-chunk splitting).
import type {
  CheckState,
  EntityHealthView,
  HealthCheckView,
  MetricsSampleView,
} from "@infra-plane/contracts";
import { type EntityHealth, getEntityHealth } from "~/lib/api";
import { deviceAddress } from "~/lib/discovery";
import { engineAddress } from "~/lib/engines";
import { parseStackKey, stackAddress } from "~/lib/runtime";
import { serviceAddress } from "~/lib/services";
import { shareKeyAddress } from "~/lib/storage";
import { nodeAddress, vmAddress } from "~/lib/tree";

/** The Check family pill for a check's state (additions §1.2): the table gives icon, label and hue. */
export const checkPill = (state: CheckState): { family: "Check"; state: CheckState } => ({
  family: "Check",
  state,
});

const STATE_RANK: Readonly<Record<CheckState, number>> = { down: 0, flapping: 1, silent: 2, up: 3 };

const worse = (a: CheckState, b: CheckState): CheckState =>
  STATE_RANK[a] <= STATE_RANK[b] ? a : b;

/** An entity key in words; null reads as a check that no entity could be found for. */
export function entityLabel(key: string | null): string {
  if (key === null) return "Cannot be placed";
  const at = key.indexOf(":");
  const kind = at > 0 ? key.slice(0, at) : "";
  const rest = key.slice(at + 1);
  switch (kind) {
    case "vm":
      return `VM ${rest}`;
    case "node":
      return `Node ${rest}`;
    case "host":
      return `Host ${rest}`;
    case "service":
      return `Service ${rest}`;
    case "share":
      return `Share ${rest}`;
    case "engine":
      return `Engine ${rest}`;
    case "device":
      return `Device ${rest}`;
    case "stack":
    case "workload": {
      const parsed = parseStackKey(rest);
      const noun = kind === "stack" ? "Stack" : "Workload";
      return parsed ? `${noun} ${parsed.stack} on ${parsed.host}` : `${noun} ${rest}`;
    }
    default:
      return key;
  }
}

/** The page of an entity, or null when it has none (a runtime host that is not a VM, a workload). */
export function entityHref(key: string | null): string | null {
  if (key === null) return null;
  const at = key.indexOf(":");
  const kind = key.slice(0, at);
  const rest = key.slice(at + 1);
  if (kind === "vm") return vmAddress(rest);
  if (kind === "node") return nodeAddress(rest);
  if (kind === "service") return serviceAddress(rest);
  if (kind === "share") return shareKeyAddress(key);
  if (kind === "engine") return engineAddress(rest);
  if (kind === "device") return deviceAddress(rest);
  if (kind === "stack") {
    const parsed = parseStackKey(rest);
    return parsed ? stackAddress(parsed.host, parsed.stack) : null;
  }
  return null;
}

/** A check's own place in the report: the row carries the check id as its element id. */
export const healthCheckHref = (checkId: string): string =>
  `/estate/reports/health#${encodeURIComponent(checkId)}`;

export interface CheckGroup {
  entity: string | null;
  checks: HealthCheckView[];
  worst: CheckState;
}

/**
 * Checks grouped by entity, in the order the server sent them (worst first), so the group with the
 * worst check leads. Checks with no entity come last.
 */
export function groupChecks(checks: readonly HealthCheckView[]): CheckGroup[] {
  const groups = new Map<string | null, CheckGroup>();
  for (const c of checks) {
    const g = groups.get(c.entity);
    if (g) {
      g.checks.push(c);
      g.worst = worse(g.worst, c.state);
    } else {
      groups.set(c.entity, { entity: c.entity, checks: [c], worst: c.state });
    }
  }
  const all = [...groups.values()];
  return [...all.filter((g) => g.entity !== null), ...all.filter((g) => g.entity === null)];
}

export interface CheckFilter {
  state?: CheckState | "";
  source?: string;
}

export function filterChecks(
  checks: readonly HealthCheckView[],
  filter: CheckFilter,
): HealthCheckView[] {
  return checks.filter(
    (c) =>
      (!filter.state || c.state === filter.state) && (!filter.source || c.source === filter.source),
  );
}

const pct = (v: number | null): string => (v === null ? "-" : `${Math.round(v)}%`);

/** The host metrics as three labelled numbers (SPEC 7.2). */
export function hostNumbers(
  s: Pick<MetricsSampleView, "cpuPct" | "memPct" | "diskPct">,
): { label: string; value: string }[] {
  return [
    { label: "CPU", value: pct(s.cpuPct) },
    { label: "Memory", value: pct(s.memPct) },
    { label: "Disk", value: pct(s.diskPct) },
  ];
}

export const FINDING_LABELS: Readonly<Record<string, string>> = {
  silent: "Never runs",
  "never-fails": "Never fails",
  misconfigured: "Misconfigured",
  "disk-pressure": "Disk pressure",
  "logs-uncapped": "Logs not capped",
};

/** True when the entity has a check, a metrics sample or a finding: the tab is shown then. */
export function hasHealthContent(view: EntityHealthView | null): boolean {
  return (
    view !== null && (view.checks.length > 0 || view.metrics.length > 0 || view.findings.length > 0)
  );
}

/**
 * The entity's health for a layout or tab loader. A failed read is null, never an error page: the
 * tab simply stays hidden, and the tab itself says what it could not read.
 */
export async function loadEntityHealthOrNull(key: string): Promise<EntityHealth | null> {
  try {
    return await getEntityHealth(key);
  } catch {
    return null;
  }
}
