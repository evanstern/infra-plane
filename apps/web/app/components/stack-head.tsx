import type { RuntimeHostState, StackDetail, WorkloadView } from "@infra-plane/contracts";
import { DropdownMenuItem } from "@infra-plane/ui/components/ui/dropdown-menu";
import { useRef } from "react";
import { useOptionalAssistant } from "~/components/assistant/assistant-provider";
import { StackDeployAction } from "~/components/deploy/stack-deploy-action";
import { ExplainMenuItem } from "~/components/explain-button";
import { nodePath, vmPath } from "~/components/node-vms";
import { Pill } from "~/components/pill";
import { EntityFrame } from "~/components/shell/entity-frame";
import { PlanMark, useWorkloadPlanner, workloadActionList } from "~/components/workload-actions";
import type { DeploysResponse } from "~/lib/deploys";
import { stackBrief } from "~/lib/entity-brief";
import { type PillSpec, stackAddress } from "~/lib/runtime";
import type { TreeFlag } from "~/lib/tree";

/**
 * The stack's head (spec 142): the brief, Deploy as its one button (TASK-189 reworks it), and an
 * Actions menu with the rest: Restart and Stop of a single workload, and "Explain this stack".
 * Each does what its old button did; a change is a plan the operator approves.
 */
export function StackHead({
  host,
  detail,
  vm,
  flag,
  tabs,
  deploys,
  needsYou,
  entityKey,
  flags,
}: {
  host: RuntimeHostState;
  detail: StackDetail;
  vm: { vmid: number; name: string; node: string } | null;
  flag: PillSpec | null;
  tabs: readonly string[];
  deploys: DeploysResponse | null;
  needsYou?: React.ReactNode;
  entityKey: string;
  flags?: Readonly<Record<string, TreeFlag>>;
}) {
  const menuRef = useRef<HTMLButtonElement>(null);
  // A single-workload stack gets its workload's actions in the head (spec 044, US3).
  const only: WorkloadView | undefined =
    detail.workloads.length === 1 ? detail.workloads[0] : undefined;
  const planner = useWorkloadPlanner(only);
  const workloadActions = only ? workloadActionList(host, only) : [];
  const base = stackAddress(host.name, detail.name);
  const brief = stackBrief(host, detail, vm);
  const assistant = useOptionalAssistant();
  const canExplain = assistant !== null && !assistant.askScreen;

  const menu = (
    <>
      {workloadActions.map((a) => (
        <DropdownMenuItem
          key={a.action}
          disabled={planner.busy}
          onSelect={() => void planner.plan(a.action)}
        >
          {a.label} {only?.name}
          <PlanMark />
        </DropdownMenuItem>
      ))}
      <ExplainMenuItem
        kind="stack"
        name={detail.name}
        label="Explain this stack"
        openerRef={menuRef}
      />
    </>
  );

  return (
    <EntityFrame
      kind="stack"
      mapKey={`stack:${entityKey}`}
      base={base}
      shown={tabs}
      breadcrumb={[
        { label: "Estate", to: "/estate" },
        ...(vm
          ? [
              { label: vm.node, to: nodePath(vm.node) },
              { label: vm.name, to: vmPath(vm.vmid) },
            ]
          : []),
        { label: detail.name, to: base },
      ]}
      name={detail.name}
      pills={flag ? <Pill spec={flag} /> : undefined}
      sentence={brief.sentence}
      facts={brief.facts}
      details={brief.details}
      needsYou={needsYou}
      flags={flags}
      primary={<StackDeployAction host={host.name} stack={detail.name} deploys={deploys} />}
      menu={workloadActions.length > 0 || canExplain ? menu : undefined}
      menuRef={menuRef}
    >
      {planner.error ? (
        <p role="alert" className="text-sm text-destructive">
          {planner.error}
        </p>
      ) : null}
    </EntityFrame>
  );
}
