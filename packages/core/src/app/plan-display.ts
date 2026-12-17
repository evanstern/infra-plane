// The plan display block of a chat turn (spec 040, SPEC 11.11) and the raw change view of a plan.
// Both are built from the plan as the store holds it, never from the model's arguments.
import type { DisplayPart, PlanPayload, PlanRawChange } from "@infra-plane/contracts";
import { isStackTarget, type PlanRecord, planTargetName } from "../domain/plan.js";

export const ACTION_LABEL: Record<PlanRecord["action"], string> = {
  "vm.start": "Start",
  "vm.shutdown": "Shut down",
  "vm.reboot": "Reboot",
  "snapshot.create": "Create a snapshot of",
  "snapshot.rollback": "Roll back",
  "snapshot.delete": "Delete snapshots of",
  "vm.backup": "Back up",
  "workload.restart": "Restart",
  "workload.stop": "Stop",
  "storage.remount": "Remount",
  "drill.run": "Restore drill of",
  "drill.cleanup": "Clean up a drill VM:",
  "vm.disk.grow": "Grow a disk of",
  "host.patch": "Patch",
  "stack.deploy": "Deploy",
  "stack.rollback": "Roll back",
  "route.sync": "Sync routes of",
  "dns.sync": "Sync DNS records of",
  "iac.apply": "Apply IaC changes to",
  "ext.call": "Call a pass-through tool:",
  "host.command": "Run a command on",
  "node.updates.refresh": "Refresh the update list of",
  "cert.renew": "Renew the certificate of",
  "network.scan": "Scan the network",
  "device.adopt": "Adopt the device",
  "device.ignore": "Ignore the device",
};

/** The name a plan's target goes by: a VM's name, a workload's, a stack's or a mount's. */
const targetNameOf = (plan: PlanRecord): string => planTargetName(plan.target);

/** The plan as it will run: its action, parameters and steps. Adapter text is not invented. */
export const planRawChange = (plan: PlanRecord): PlanRawChange => {
  // A stack plan's step carries the runner's command line, secrets elided (spec 058).
  const command = isStackTarget(plan.target)
    ? (plan.steps[0]?.params as { command?: unknown } | undefined)?.command
    : undefined;
  return {
    action: plan.action,
    params: plan.params,
    steps: plan.steps.map((s) => ({ index: s.index, kind: s.kind, params: s.params })),
    ...(typeof command === "string" ? { command } : {}),
  };
};

const scalarOf = (v: unknown): string =>
  typeof v === "string" ? v : (JSON.stringify(v) ?? String(v));

/**
 * The raw change as one line, read from the stored plan (spec 123, I7): the action, its parameters
 * as `key: value`, and the runner's command where there is one. For lists and the Inbox, where the
 * full section does not fit; it is never written by an agent or the model, so it can sit beside
 * any summary. Clipped at `max` characters.
 */
export const planRawChangeLine = (plan: PlanRecord, max = 300): string => {
  // A list's plan may be a lighter record than the plan page's; a missing part reads as empty.
  const raw = planRawChange({ ...plan, steps: plan.steps ?? [], params: plan.params ?? {} });
  const params = Object.entries(raw.params).map(([k, v]) => `${k}: ${scalarOf(v)}`);
  const line = [raw.action, ...(params.length > 0 ? [`(${params.join(", ")})`] : [])]
    .concat(raw.command ? [`$ ${raw.command}`] : [])
    .join(" ")
    .replace(/\s+/g, " ");
  return line.length <= max ? line : `${line.slice(0, max - 1)}…`;
};

/** One line naming the change, for example "Reboot vm-example-01". */
export const planTitle = (plan: PlanRecord): string =>
  `${ACTION_LABEL[plan.action]} ${targetNameOf(plan)}`;

/** The first sentence of the expected result that says what is lost, else its first sentence. */
export const lossLine = (plan: PlanRecord): string => {
  const sentences = plan.expectedResult.split(/(?<=\.)\s+/).filter((s) => s !== "");
  return sentences.find((s) => /\blost\b/i.test(s)) ?? sentences[0] ?? plan.expectedResult;
};

export const planPath = (plan: PlanRecord): string => `/plans/${encodeURIComponent(plan.id)}`;

export type PlanVariant = PlanPayload["variant"];

/** First plan full, further plans rows; a destructive plan is compact wherever it falls. */
export const planVariant = (plan: PlanRecord, position: number): PlanVariant =>
  plan.destructive ? "compact" : position === 0 ? "full" : "row";

export const planPayload = (plan: PlanRecord, variant: PlanVariant): PlanPayload => {
  const common = {
    planId: plan.id,
    version: plan.version,
    status: plan.status,
    action: plan.action,
    title: planTitle(plan),
    target: {
      vmid: plan.target.vmid,
      name: targetNameOf(plan),
      node: plan.target.kind === "vm" || plan.target.kind === undefined ? plan.target.node : null,
    },
    destructive: plan.destructive,
    planPath: planPath(plan),
    ...(plan.taint ? { taint: plan.taint } : {}),
  };
  switch (variant) {
    case "full":
      return {
        variant,
        ...common,
        expectedResult: plan.expectedResult,
        steps: plan.steps.map((s) => ({ index: s.index, kind: s.kind })),
        expiresAt: plan.expiresAt,
        proposedBy: plan.requestedBy,
        via: "assistant",
        rawChange: planRawChange(plan),
        ...(plan.blastRadius ? { blastRadius: plan.blastRadius } : {}),
        ...(plan.previews && plan.previews.length > 0 ? { previews: [...plan.previews] } : {}),
        ...(plan.warnings && plan.warnings.length > 0 ? { warnings: [...plan.warnings] } : {}),
        ...(plan.brief ? { brief: plan.brief } : {}),
      };
    case "row":
      return { variant, ...common };
    case "compact":
      return { variant, ...common, loss: lossLine(plan) };
  }
};

/** A plan the turn created, tied to the call that made it. */
export interface CreatedPlan {
  readonly callId: string;
  readonly plan: PlanRecord;
}

/** One `plan` block per created plan, in call order; `handleOf` gives each call's result handle. */
export const buildPlanDisplays = (
  created: readonly CreatedPlan[],
  handleOf: (callId: string) => string | null,
): DisplayPart[] =>
  created.map(({ callId, plan }, position) => {
    const payload = planPayload(plan, planVariant(plan, position));
    const text =
      payload.variant === "compact"
        ? `${payload.title}. Destructive: ${payload.loss} Review and approve on the plan page.`
        : `${payload.title}. Plan ${plan.id}, ${plan.status}. ${plan.expectedResult}`;
    return {
      id: `display-${callId}`,
      kind: "plan",
      handle: handleOf(callId),
      caption: payload.title,
      payload,
      cap: null,
      fallbackText: text,
      asOf: plan.updatedAt,
      openFullSize: payload.planPath,
    } as DisplayPart;
  });
