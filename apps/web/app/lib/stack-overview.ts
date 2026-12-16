// The words the stack Overview uses (spec 161): a container row, the storage and networks line, the
// Reconcile line, a known image update as a "Needs you" item, and the dots on the stack's tabs.
// Pure; nothing here invents a reason the data does not carry.
import type {
  EntityHealthView,
  ImageUpdateView,
  ReconcileView,
  StackDetail,
  StackDrift,
  WorkloadView,
} from "@infra-plane/contracts";
import { formatDuration } from "@infra-plane/ui/lib/format";
import type { ConfigCheckView } from "~/lib/drift-checks";
import { updatePath } from "~/lib/image-updates";
import { uptimeSec } from "~/lib/runtime";
import { needsAttention, type TreeFlag } from "~/lib/tree";

export interface ContainerRow {
  name: string;
  state: WorkloadView["state"];
  health: NonNullable<WorkloadView["health"]> | null;
  /** "9d 2h", or null when it is not running. */
  uptime: string | null;
  restarts: number | null;
}

/** One container's one line: name, state, health, uptime. */
export function containerRow(w: WorkloadView): ContainerRow {
  const up = uptimeSec(w);
  return {
    name: w.name,
    state: w.state,
    health: w.health ?? null,
    uptime: up === null ? null : formatDuration(up),
    restarts: w.restartCount ?? null,
  };
}

const count = (n: number, one: string): string =>
  n === 0 ? `no ${one}s` : `${n} ${one}${n === 1 ? "" : "s"}`;

/**
 * The storage and networks line: "3 volumes, 2 networks" and whether all are in use. Only a section
 * the host declares is counted; null when it declares neither (the line is then left out).
 */
export function storageLine(
  detail: Pick<StackDetail, "volumes" | "networks">,
): { title: string; sub: string } | null {
  const { volumes, networks } = detail;
  if (!volumes && !networks) return null;
  const parts = [
    ...(volumes ? [count(volumes.length, "volume")] : []),
    ...(networks ? [count(networks.length, "network")] : []),
  ];
  const unused =
    (volumes?.filter((v) => v.mounts.length === 0).length ?? 0) +
    (networks?.filter((n) => n.workloadIds.length === 0).length ?? 0);
  const total = (volumes?.length ?? 0) + (networks?.length ?? 0);
  const sub =
    total === 0 ? "nothing declared" : unused === 0 ? "all in use" : `${unused} not in use`;
  const title = parts.join(", ");
  return { title: title.charAt(0).toUpperCase() + title.slice(1), sub };
}

/** The Reconcile line: whether it is on. The explanation and the switch open under it. */
export function reconcileLine(view: ReconcileView): { title: string; sub: string } {
  return view.effective
    ? {
        title: "Reconcile is on: a deploy plan is proposed when a check finds drift",
        sub: "on",
      }
    : { title: "Reconcile is off", sub: "off" };
}

export interface UpdateNeed {
  id: string;
  title: string;
  href: string;
}

/**
 * Known image updates as "Needs you" items, worded like the Inbox's. An update a pending deploy plan
 * already carries is that plan's evidence, which the Inbox item already lists, so it is left out.
 */
export function updateNeeds(updates: readonly ImageUpdateView[] | null | undefined): UpdateNeed[] {
  return (updates ?? [])
    .filter((u) => u.absorbedBy === null)
    .map((u) => ({
      id: u.id,
      title: `Image update: ${u.image} ${u.current} → ${u.candidate}`,
      href: updatePath(u.id),
    }));
}

/**
 * The dots on a stack's tabs (spec 156): Health when its worst check needs attention, Changes when
 * drift is found. Only a flag `needsAttention` accepts is returned.
 */
export function stackTabFlags(input: {
  health: Pick<EntityHealthView, "worst"> | null;
  drift: Pick<StackDrift, "declared" | "onHost" | "running"> | null;
  config: Pick<ConfigCheckView, "config"> | null;
}): Record<string, TreeFlag> {
  const flags: Record<string, TreeFlag> = {};
  const worst = input.health?.worst;
  if (worst) {
    const f: TreeFlag = { family: "Check", state: worst };
    if (needsAttention(f)) flags.health = f;
  }
  const drifted =
    [input.drift?.declared, input.drift?.onHost, input.drift?.running].some(
      (s) => s === "drifted" || s === "missing",
    ) || input.config?.config.state === "drifted";
  if (drifted) {
    const f: TreeFlag = { family: "Drift", state: "drifted" };
    if (needsAttention(f)) flags.changes = f;
  }
  return flags;
}
