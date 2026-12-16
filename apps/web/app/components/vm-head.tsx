import type { ForecastDetail } from "@infra-plane/contracts";
import { EffectMark } from "@infra-plane/ui/components/ds/effect-mark";
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { DropdownMenuItem } from "@infra-plane/ui/components/ui/dropdown-menu";
import { useRef } from "react";
import { Link } from "react-router";
import { useCheckVm } from "~/components/agents/check-vm";
import { ExplainMenuItem } from "~/components/explain-button";
import { nodePath } from "~/components/node-vms";
import { EntityFrame } from "~/components/shell/entity-frame";
import { useVmPlanner } from "~/components/vm-actions";
import { ConsoleAction } from "~/components/vm-console";
import type { Inventory } from "~/lib/api";
import { availableVmPowerActions } from "~/lib/commands";
import { vmBrief } from "~/lib/entity-brief";
import type { TreeFlag } from "~/lib/tree";

/**
 * The VM's head (spec 142): the brief, Console as the one button, and an Actions menu holding the
 * rest. Every item does exactly what its old button did: a power change or a backup is a plan the
 * operator approves, "Check this VM" starts an agent run, "Explain this VM" asks the assistant.
 */
export function VmHead({
  vm,
  stale,
  confirmedAt,
  tabs,
  flags,
  stackCount,
  canBackUp,
  canConsole,
  hasAgentRuntime,
  diskForecast,
  needsYou,
  children,
}: {
  vm: Inventory["vms"][number];
  stale: boolean;
  confirmedAt: Inventory["confirmedAt"];
  tabs: readonly string[];
  /** The tabs that need attention, by tab id (spec 160): the Health and Backups dots. */
  flags?: Readonly<Record<string, TreeFlag>>;
  stackCount: number;
  canBackUp: boolean;
  canConsole: boolean;
  hasAgentRuntime: boolean;
  diskForecast: ForecastDetail | null;
  needsYou?: React.ReactNode;
  children?: React.ReactNode;
}) {
  const menuRef = useRef<HTMLButtonElement>(null);
  const planner = useVmPlanner(vm);
  const check = useCheckVm(vm);
  const brief = vmBrief(vm, { stackCount, diskForecast });
  const power = availableVmPowerActions(vm, stale);
  const showBackUp = canBackUp && !stale && !vm.lock;
  const busy = planner.busy || check.busy;
  const error = planner.error ?? check.error;

  const menu = (
    <>
      {power.map((a) => (
        <DropdownMenuItem
          key={a.action}
          data-run={a.id}
          disabled={busy}
          onSelect={() => void planner.plan(a.action)}
        >
          {a.label}
        </DropdownMenuItem>
      ))}
      {showBackUp ? (
        <DropdownMenuItem data-run="backup" disabled={busy} onSelect={() => void planner.backUp()}>
          Back up now
        </DropdownMenuItem>
      ) : null}
      <DropdownMenuItem
        data-run="check"
        disabled={busy || !hasAgentRuntime}
        aria-describedby={hasAgentRuntime ? undefined : "check-vm-reason"}
        onSelect={() => void check.check()}
      >
        Check this VM
        <EffectMark effect="run" className="ml-auto" />
      </DropdownMenuItem>
      {hasAgentRuntime ? null : (
        <DropdownMenuItem asChild>
          <Link to="/settings" id="check-vm-reason" data-slot="check-vm-reason" className="text-xs">
            No agent runtime is configured. Add one in Settings
          </Link>
        </DropdownMenuItem>
      )}
      <ExplainMenuItem kind="VM" name={vm.name} label="Explain this VM" openerRef={menuRef} />
    </>
  );

  return (
    <EntityFrame
      kind="vm"
      mapKey={`vm:${vm.vmid}`}
      base={`/estate/vms/${vm.vmid}`}
      shown={tabs}
      flags={flags}
      breadcrumb={[
        { label: "Estate", to: "/estate" },
        { label: vm.node, to: nodePath(vm.node) },
        { label: vm.name, to: `/estate/vms/${vm.vmid}` },
      ]}
      name={vm.name}
      pills={
        <StatusBadge
          family="VM"
          state={vm.status}
          stale={stale ? { confirmedAt, nowMs: Date.now() } : undefined}
        />
      }
      lock={vm.lock}
      sentence={brief.sentence}
      facts={brief.facts}
      details={brief.details}
      needsYou={needsYou}
      primary={<ConsoleAction vm={vm} canConsole={canConsole} />}
      menu={menu}
      menuRef={menuRef}
    >
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {children}
    </EntityFrame>
  );
}
