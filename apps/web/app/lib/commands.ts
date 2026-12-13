// The command bar's Run registry (spec 035 D1, D2): the actions an entity offers, one list per
// entity kind. Pure: no React, no fetching.
//
// Run never writes. A command's `href` is the entity's page with `?run=<id>`; the page shows the
// built action with a one-line prompt and its normal button, and only that button makes a plan.
//
// HOW A CARD ADDS A RUN COMMAND
//   1. Add one entry to the kind's list in `RUN_COMMANDS` below: `id` (the `?run=` value), `label`,
//      `state` (null when the entity does not offer it now; otherwise whether it is enabled) and
//      `href`.
//   2. Have the page the href lands on read `run` from its query string and focus the matching
//      built control (see `useRunRequest` in components/command-bar/run-request.tsx).
// Nothing in the bar changes.
import type { PlanAction } from "~/lib/api";
import type { EntityKind } from "~/lib/entity-tabs";

/** What the registry reads of a VM: what the VM actions component reads, plus the page flags. */
export interface VmFacts {
  vmid: number;
  status: string;
  lock: string | null;
  /** The hypervisor is unreachable: the page disables changes. */
  stale: boolean;
  /** The hypervisor reports `backups.create`. */
  canBackUp: boolean;
}

export interface RunEntity {
  kind: EntityKind;
  name: string;
  /** The entity's page address. */
  to: string;
  vm?: VmFacts;
}

/** Offered and usable (`disabledReason` null), or offered but disabled with the reason. */
export interface RunState {
  disabledReason: string | null;
}

export interface RunCommand {
  id: string;
  label: string;
  state: (entity: RunEntity) => RunState | null;
  href: (entity: RunEntity) => string;
}

/** A command resolved for one entity: what the bar lists. */
export interface RunItem {
  id: string;
  label: string;
  href: string;
  entityName: string;
  disabledReason: string | null;
}

export interface VmPowerAction {
  id: string;
  action: PlanAction;
  label: string;
  /** The VM state the action applies in. */
  when: string;
}

/** The VM power actions and the state each applies in. The one source for the page and the bar. */
export const VM_POWER_ACTIONS: readonly VmPowerAction[] = [
  { id: "start", action: "vm.start", label: "Start", when: "stopped" },
  { id: "shutdown", action: "vm.shutdown", label: "Shut down", when: "running" },
  { id: "reboot", action: "vm.reboot", label: "Reboot", when: "running" },
];

/** The power actions the VM page shows: none while stale or locked, else those for its state. */
export function availableVmPowerActions(
  vm: { status: string; lock: string | null },
  stale: boolean,
): VmPowerAction[] {
  return stale || vm.lock ? [] : VM_POWER_ACTIONS.filter((a) => a.when === vm.status);
}

/** Why a VM's changes are disabled, or null when they are not. */
function blockedReason(vm: VmFacts): string | null {
  if (vm.stale) return "Hypervisor unreachable";
  if (vm.lock) return `VM is locked (${vm.lock})`;
  return null;
}

function vmFacts(entity: RunEntity): VmFacts | null {
  return entity.kind === "vm" ? (entity.vm ?? null) : null;
}

const withRun = (path: string, id: string): string => `${path}?run=${encodeURIComponent(id)}`;

const vmPowerCommands: RunCommand[] = VM_POWER_ACTIONS.map((a) => ({
  id: a.id,
  label: a.label,
  state: (entity) => {
    const vm = vmFacts(entity);
    if (!vm || vm.status !== a.when) return null;
    return { disabledReason: blockedReason(vm) };
  },
  href: (entity) => withRun(entity.to, a.id),
}));

export const RUN_COMMANDS: Record<EntityKind, readonly RunCommand[]> = {
  node: [],
  stack: [],
  service: [],
  share: [],
  engine: [],
  device: [],
  vm: [
    ...vmPowerCommands,
    {
      id: "backup",
      label: "Back up now",
      state: (entity) => {
        const vm = vmFacts(entity);
        if (!vm?.canBackUp) return null;
        return { disabledReason: blockedReason(vm) };
      },
      href: (entity) => withRun(entity.to, "backup"),
    },
    {
      id: "snapshot",
      label: "Take a snapshot",
      state: (entity) => {
        const vm = vmFacts(entity);
        if (!vm) return null;
        return { disabledReason: blockedReason(vm) };
      },
      href: (entity) => withRun(`${entity.to}/snapshots`, "snapshot"),
    },
  ],
};

/** The commands `entity` offers now, in registry order. */
export function runItemsFor(entity: RunEntity | null): RunItem[] {
  if (!entity) return [];
  const items: RunItem[] = [];
  for (const command of RUN_COMMANDS[entity.kind]) {
    const state = command.state(entity);
    if (!state) continue;
    items.push({
      id: command.id,
      label: command.label,
      href: command.href(entity),
      entityName: entity.name,
      disabledReason: state.disabledReason,
    });
  }
  return items;
}

/** The one-line prompt a page shows for `?run=<id>` ("Plan a reboot of demo-web?"). */
export function runPrompt(id: string, name: string): string | null {
  switch (id) {
    case "start":
      return `Plan starting ${name}?`;
    case "shutdown":
      return `Plan a shutdown of ${name}?`;
    case "reboot":
      return `Plan a reboot of ${name}?`;
    case "backup":
      return `Plan a backup of ${name} now?`;
    case "snapshot":
      return `Plan a snapshot of ${name}?`;
    default:
      return null;
  }
}
