// A runbook step's plan, shown in the step (spec 153, ADR-0132). The preview of a step that writes
// is its plan: for a command the exact text, where it runs and as whom; for a tool cell what the
// plan will change. Below it the buttons: Approve and run, Approve only, and Skip. A plan that is
// approved shows ADR-0130's band; a destructive plan only links to its plan page.
import type { PlanDetailView, RunbookStepPreview, RunbookStepView } from "@infra-plane/contracts";
import { JsonBlock } from "@infra-plane/ui/components/ds/json-block";
import { ApprovedBand, PlanActions } from "@infra-plane/ui/components/ds/plan-actions";
import { Link } from "react-router";
import { planChangeWords, planPathOf } from "~/lib/runbooks";

const pre =
  "mono m-0 max-h-72 overflow-auto whitespace-pre-wrap rounded-md border bg-bg-sunken p-2 text-xs [overflow-wrap:anywhere]";

interface Shown {
  heading: string;
  command: { text: string; host: string; account: string | null; timeoutSec: number } | null;
  /** A tool cell's plan: the action and the parameters it will be made with. */
  tool: { action: string; params: unknown } | null;
  changes: string;
}

/** What the step shows: the plan once there is one (its own text), else the preview. */
function shownOf(
  preview: RunbookStepPreview | null,
  plan: PlanDetailView | null,
  step: RunbookStepView,
): Shown | null {
  if (plan?.action === "host.command") {
    const target = plan.target as { entity?: string; account?: string };
    const host = target.entity ?? step.host ?? "the host";
    return {
      heading: `Run this command on ${host}?`,
      command: {
        text: String(plan.params.command ?? ""),
        host,
        account: target.account ?? null,
        timeoutSec: Number(plan.params.timeoutSec ?? 0),
      },
      tool: null,
      changes: "Runs a command on the host",
    };
  }
  if (plan) {
    return {
      heading: plan.brief?.title ?? `Propose a plan for ${plan.action}?`,
      command: null,
      tool: { action: plan.action, params: plan.params },
      changes: plan.expectedResult || "Changes what the plan says once it is applied",
    };
  }
  if (!preview) return null;
  if (preview.command) {
    return {
      heading: `Run this command on ${preview.command.host}?`,
      command: preview.command,
      tool: null,
      changes: planChangeWords(preview),
    };
  }
  const action = typeof step.input?.action === "string" ? step.input.action : null;
  return {
    heading: action ? `Propose a plan for ${action}?` : (preview.summary.split(". ")[0] ?? ""),
    command: null,
    tool: action ? { action, params: step.input?.params ?? step.input } : null,
    changes: planChangeWords(preview),
  };
}

export interface StepPlanProps {
  step: RunbookStepView;
  preview: RunbookStepPreview | null;
  plan: PlanDetailView | null;
  /** The proposed plan is not the one the preview showed (ADR-0132 decision 2). */
  differs: boolean;
  /** Why the apply half was refused; the approval stands. */
  refusal: string | null;
  busy: boolean;
  nowMs: number;
  /** Whether this viewer may act on the step: the run is open and this is the step it waits on. */
  canAct: boolean;
  onApproveAndRun: () => void;
  onApproveOnly: () => void;
  onRunNow: () => void;
  /** The step's Skip control, placed beside the buttons. */
  skip: React.ReactNode;
}

export function StepPlan(props: StepPlanProps) {
  const { step, preview, plan, differs, refusal, busy, nowMs, canAct } = props;
  const shown = shownOf(preview, plan, step);
  if (!shown) return null;
  const planId = plan?.id ?? step.planId;
  const warnings = plan?.warnings ?? [];
  const approved = plan?.status === "approved";
  const running = plan?.status === "applying" || step.state === "running";
  const pending = plan === null || plan.status === "pending";

  const facts = (
    <dl className="m-0 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1">
      {shown.command ? (
        <>
          <dt className="text-fg-muted">Runs as</dt>
          <dd className="m-0">
            <span className="mono">{shown.command.account ?? "the runbook account"}</span> on{" "}
            <span data-slot="command-host" className="mono">
              {shown.command.host}
            </span>
            , stops after {shown.command.timeoutSec} s
          </dd>
        </>
      ) : null}
      <dt className="text-fg-muted">Changes</dt>
      <dd className="m-0">{shown.changes}</dd>
    </dl>
  );

  return (
    <div data-slot="step-plan" className="space-y-3 rounded-md border bg-bg-sunken p-3">
      <h3 className="m-0 text-base font-semibold [overflow-wrap:anywhere]">{shown.heading}</h3>
      {differs ? (
        <p data-slot="plan-differs" role="status" className="m-0 font-medium text-destructive">
          The plan differs from what was shown. Check it before approving.
        </p>
      ) : null}
      {shown.command ? (
        <pre data-slot="command-text" className={pre}>
          {shown.command.text}
        </pre>
      ) : shown.tool ? (
        <JsonBlock value={shown.tool.params} label={`Parameters of ${shown.tool.action}`} />
      ) : null}
      {facts}

      {plan?.destructive ? (
        <p data-slot="destructive-note" className="m-0 font-medium">
          This plan deletes or replaces something. Approve it on its plan page.{" "}
          <Link
            to={planPathOf(plan.id)}
            className="text-fg-accent underline-offset-2 hover:underline"
          >
            Open the plan page
          </Link>
        </p>
      ) : running ? (
        <p role="status" data-slot="plan-running" className="m-0 font-medium">
          Running…
        </p>
      ) : approved && plan ? (
        <ApprovedBand
          expiresAt={plan.expiresAt}
          nowMs={nowMs}
          busy={busy}
          refusal={refusal}
          {...(canAct ? { onRun: props.onRunNow } : { runHref: planPathOf(plan.id) })}
        />
      ) : pending && canAct ? (
        <PlanActions
          destructive={false}
          target=""
          lossSummary=""
          planVersion={plan?.version ?? 0}
          status="pending"
          expiresAt={plan?.expiresAt ?? ""}
          scope={planId ?? "step"}
          busy={busy}
          shortcut={false}
          {...(warnings.length > 0
            ? { blockedReason: "This plan has warnings. Review and approve it on its plan page." }
            : {})}
          onApproveAndRun={props.onApproveAndRun}
          onApprove={props.onApproveOnly}
        />
      ) : null}

      {canAct && !approved && !running ? props.skip : null}

      {plan ? (
        <p data-slot="plan-fine-print" className="m-0 text-xs text-fg-muted">
          Plan <span className="mono [overflow-wrap:anywhere]">{plan.id}</span>, version{" "}
          {plan.version}, action {plan.action}.{" "}
          <Link
            to={planPathOf(plan.id)}
            className="text-fg-accent underline-offset-2 hover:underline"
          >
            Open the plan page
          </Link>
        </p>
      ) : null}
    </div>
  );
}
