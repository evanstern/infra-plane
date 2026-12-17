import type {
  ApprovalView,
  PlanBrief,
  PlanOutcome,
  PlanPayload,
  PlanRawChange,
  PlanStatus,
  PlanStepView,
} from "@infra-plane/contracts";
import { ChevronRight } from "lucide-react";
import { type ReactNode, useState } from "react";
import { formatDuration, formatTime, useTimeFormat } from "../../lib/format";
import { stepLabelOf } from "../../lib/step-labels";
import { cn } from "../../lib/utils";
import { ActorTag } from "./actor-tag";
import { BlockFrame } from "./block-frame";
import { ApprovedBand, lapseText, PlanActions } from "./plan-actions";
import { BriefFacts, PlanBand } from "./plan-card";
import { SandboxCheckSummary } from "./plan-previews";
import { StatusBadge } from "./status-badge";

export type PlanFull = Extract<PlanPayload, { variant: "full" }>;
export type PlanRowPayload = Extract<PlanPayload, { variant: "row" }>;
export type PlanCompactPayload = Extract<PlanPayload, { variant: "compact" }>;

const targetText = (t: { name: string; vmid: number | null; node: string | null }) =>
  `${t.name}${t.vmid !== null ? ` (VMID ${t.vmid})` : ""}${t.node !== null ? ` on node ${t.node}` : ""}`;

const planLink = "font-medium text-fg-accent underline-offset-2 hover:underline";

/** How many facts the block shows before "N more facts" (the mock-up's three). */
export const BLOCK_FACTS = 3;

/** The plan as the page has read it: what the block shows once it knows more than the payload. */
export interface PlanBlockCurrent {
  status: PlanStatus;
  version: number;
  approval: ApprovalView | null;
  rawChange?: PlanRawChange;
  brief?: PlanBrief;
  /** The steps with their statuses: the running progress and the elapsed time read these. */
  steps?: readonly PlanStepView[];
  outcome?: PlanOutcome | null;
  outcomeMessage?: string | null;
}

/** Steps done, the step now running (1-based, null when none), and the total. */
export function progressOf(steps: readonly PlanStepView[]): {
  done: number;
  current: PlanStepView | null;
  total: number;
} {
  const done = steps.filter((s) => s.status === "succeeded" || s.status === "skipped").length;
  const current =
    steps.find((s) => s.status === "running") ?? steps.find((s) => s.status === "pending") ?? null;
  return { done, current, total: steps.length };
}

/** From the first step's start to the last step's end, in words; null when the steps carry no times. */
export function elapsedOf(steps: readonly PlanStepView[]): string | null {
  const starts = steps.flatMap((s) => (s.startedAt ? [Date.parse(s.startedAt)] : []));
  const ends = steps.flatMap((s) => (s.endedAt ? [Date.parse(s.endedAt)] : []));
  if (starts.length === 0 || ends.length === 0) return null;
  const seconds = Math.max(0, Math.round((Math.max(...ends) - Math.min(...starts)) / 1000));
  // Under a second is not worth a sentence.
  return seconds < 1 ? null : formatDuration(seconds);
}

/** The facts: the first three, the rest behind "N more facts" which opens in place. */
function Facts({ brief }: { brief: PlanBrief }) {
  const shown = brief.facts.slice(0, BLOCK_FACTS);
  const rest = brief.facts.slice(BLOCK_FACTS);
  return (
    <>
      <BriefFacts facts={shown} />
      {rest.length > 0 ? (
        <details data-slot="more-facts" className="group text-sm">
          <summary className="flex w-fit cursor-pointer list-none items-center gap-1 rounded-sm font-medium text-fg-accent outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
            <ChevronRight
              aria-hidden="true"
              className="size-3.5 transition-transform group-open:rotate-90"
            />
            {rest.length} more {rest.length === 1 ? "fact" : "facts"}
          </summary>
          <div className="pt-2">
            <BriefFacts facts={rest} />
          </div>
        </details>
      ) : null}
    </>
  );
}

/** "Step 3 of 5: Run the checks", with a bar of the steps done; live where the page polls. */
function RunProgress({ steps }: { steps: readonly PlanStepView[] }) {
  const { done, current, total } = progressOf(steps);
  const n = current ? current.index + 1 : Math.min(done + 1, total);
  const label = current ? stepLabelOf(current.kind) : "starting";
  return (
    <div data-slot="plan-progress" className="flex flex-col gap-2" role="status">
      <p className="m-0 flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
        <span className="font-semibold">
          {total > 0 ? `Step ${n} of ${total}: ${label}` : "Starting"}
        </span>
        {total > 0 ? <span className="text-fg-muted">{done} done</span> : null}
      </p>
      <div
        role="progressbar"
        aria-label="Steps done"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={done}
        className="h-1.5 overflow-hidden rounded-full bg-bg-sunken"
      >
        <div
          className="h-full rounded-full bg-bg-primary"
          style={{ width: total > 0 ? `${Math.round((done / total) * 100)}%` : "0%" }}
        />
      </div>
      <p className="m-0 text-sm text-fg-muted">
        It keeps running if you leave. The result will appear here.
      </p>
    </div>
  );
}

/** The outcome in words, from the outcome message, with the time it took. */
function Finished({
  outcome,
  message,
  steps,
}: {
  outcome: PlanOutcome | null;
  message: string | null;
  steps: readonly PlanStepView[];
}) {
  const elapsed = elapsedOf(steps);
  const failed = outcome === "failed";
  const unknown = outcome === "unknown";
  return (
    <p data-slot="plan-finished" data-outcome={outcome ?? undefined} className="m-0 text-sm">
      <span className={cn("font-semibold", failed && "text-destructive")}>
        {failed ? "It failed." : unknown ? "The result is not known." : "Done."}
      </span>
      {message ? ` ${message.charAt(0).toUpperCase()}${message.slice(1)}` : ""}
      {elapsed ? <span className="text-fg-muted"> Took {elapsed}.</span> : null}
    </p>
  );
}

export interface PlanBlockProps {
  /** The full payload of the turn's first plan. */
  plan: PlanFull;
  /** The plan as it stands now (a reload, a decision, a poll while it runs). */
  current?: PlanBlockCurrent | null;
  nowMs: number;
  busy?: boolean;
  /** A refusal from the last decision, as text. */
  error?: string | null;
  /** Approve only; it sends exactly the version the block showed. */
  onApprove: (planVersion: number) => void;
  /** Approve, then apply (ADR-0130). Absent: the block offers Approve only. */
  onApproveAndRun?: (planVersion: number) => void;
  /** Run an approved plan nothing has applied. Absent: the block links to the plan page. */
  onRun?: () => void;
  /** Why the apply half of Approve and run was refused; the band shows it. */
  runRefusal?: string | null;
  onReject: () => void;
  className?: string;
}

/**
 * The plan block (SPEC 8.2, spec 147): the plan's brief in a column with the buttons of its state.
 * The shared embed for chat, the Inbox pane, the run page and the incident page: a host passes the
 * payload, the plan as it stands (`current`, kept fresh by the host: poll while `applying`) and the
 * callbacks it can honour; a callback left out removes its button, and Run now falls back to a link
 * to the plan page. `plan.brief` and `current.brief` fall back to the target and expected result.
 *
 * States: pending (sentence, facts, Approve and run / Approve only / Reject), approved (band, Run
 * now), applying (step n of m), applied (outcome in words), rejected (who and when), expired and
 * invalid ("Lapsed", "No longer valid" with the reason). A destructive plan has no approve or run
 * control in any state; it links to the plan page (ADR-0080 decision 4, ADR-0130 decision 3). The
 * raw change is one link away ("Exactly what will run", the plan page's raw tab); approving does
 * not wait on it (ADR-0080 decision 3).
 */
export function PlanBlock({
  plan,
  current,
  nowMs,
  busy,
  error,
  onApprove,
  onApproveAndRun,
  onRun,
  runRefusal,
  onReject,
  className,
}: PlanBlockProps) {
  const timeFormat = useTimeFormat();
  const status = current?.status ?? plan.status;
  const version = current?.version ?? plan.version;
  const brief = current?.brief ?? plan.brief;
  const steps = current?.steps;
  const approval = current?.approval ?? null;
  const title = brief?.title ?? plan.title;
  const stepCount = steps?.length ?? plan.steps.length;
  const tabLink = (tab: string) => `${plan.planPath}#${tab}`;
  const destructive = plan.destructive;
  const decided = approval ? (
    <ActorTag kind="operator" name={approval.operator.displayName} />
  ) : null;
  const whenDecided = approval ? formatTime(approval.decidedAt, timeFormat) : "";

  let body: ReactNode;
  if (status === "pending") {
    body = (
      <>
        {brief ? (
          <>
            <p data-slot="brief-sentence" className="m-0 text-sm">
              {brief.sentence}
            </p>
            <Facts brief={brief} />
            <SandboxCheckSummary previews={plan.previews} />
          </>
        ) : (
          <div data-slot="plan-summary" className="flex flex-col gap-1.5 text-sm">
            <p className="m-0">{targetText(plan.target)}</p>
            <SandboxCheckSummary previews={plan.previews} />
            <p className="m-0 rounded-md bg-bg-sunken p-2 font-medium">
              Expected result: {plan.expectedResult}
            </p>
          </div>
        )}
        {destructive ? (
          <p data-slot="plan-destructive" className="m-0 text-sm">
            <span className="font-semibold">Destructive.</span> Review and approve on the plan page.{" "}
            <a href={plan.planPath} className={planLink}>
              Open the plan page
              <span className="sr-only"> for {plan.planId}</span>
            </a>
          </p>
        ) : (
          <>
            <PlanActions
              destructive={false}
              target={plan.target.name}
              lossSummary=""
              planVersion={version}
              status={status}
              expiresAt={plan.expiresAt}
              scope={`block:${plan.planId}`}
              busy={busy}
              shortcut={false}
              {...(plan.taint
                ? {
                    blockedReason:
                      "The guard flagged something this plan came from. Open it to review the reasons before approving.",
                  }
                : plan.warnings && plan.warnings.length > 0
                  ? {
                      blockedReason: `This plan has a warning (${plan.warnings.map((w) => w.code).join(", ")}). Open the plan page to approve it.`,
                    }
                  : {})}
              {...(onApproveAndRun ? { onApproveAndRun } : {})}
              onApprove={onApprove}
              onReject={onReject}
            />
            {plan.taint ? (
              <p data-slot="plan-taint" className="m-0 text-sm">
                <a href={plan.planPath} className={planLink}>
                  Open to review
                  <span className="sr-only"> {plan.planId}</span>
                </a>
              </p>
            ) : null}
            <p data-slot="plan-lapse" className="m-0 text-xs text-fg-muted">
              {lapseText(plan.expiresAt, nowMs, timeFormat)}.
            </p>
          </>
        )}
      </>
    );
  } else if (status === "approved" && busy && !destructive) {
    // Run now was pressed here and the apply has not shown a step yet.
    body = <RunProgress steps={steps ?? []} />;
  } else if (status === "approved") {
    body = (
      <>
        {decided ? (
          <p
            data-slot="plan-settled"
            data-decision="approve"
            className="m-0 flex flex-wrap items-center gap-x-1.5 text-sm text-fg-muted"
          >
            {decided}
            <span>
              approved version {approval?.planVersion}{" "}
              {approval?.via === "chat"
                ? "in chat"
                : approval?.via === "runbook-run"
                  ? "with the runbook run's approval"
                  : "on the plan page"}
              , at {whenDecided}.
            </span>
          </p>
        ) : null}
        <ApprovedBand
          expiresAt={plan.expiresAt}
          nowMs={nowMs}
          busy={busy}
          {...(onRun && !destructive ? { onRun } : { runHref: plan.planPath })}
          refusal={runRefusal ?? null}
        />
      </>
    );
  } else if (status === "applying") {
    body = <RunProgress steps={steps ?? []} />;
  } else if (status === "applied") {
    body = (
      <Finished
        outcome={current?.outcome ?? null}
        message={current?.outcomeMessage ?? null}
        steps={steps ?? []}
      />
    );
  } else if (status === "rejected") {
    body = (
      <p
        data-slot="plan-settled"
        data-decision="reject"
        className="m-0 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm"
      >
        {decided ? (
          <>
            {decided}
            <span>rejected it at {whenDecided}.</span>
          </>
        ) : (
          <span>Rejected.</span>
        )}
        <span className="text-fg-muted">Nothing ran.</span>
      </p>
    );
  } else {
    // Expired or invalid: said in words, with the reason, and no button.
    const lapsed = status === "expired";
    body = (
      <p data-slot="plan-settled" data-state={status} className="m-0 text-sm">
        <span className="font-semibold">{lapsed ? "Lapsed." : "No longer valid."}</span>{" "}
        {lapsed
          ? approval
            ? "The approval ran out before the plan was run. Nothing ran."
            : "Nobody approved it in time. Nothing ran."
          : "What it was planned against has changed since, so it will not run. Ask for a new plan."}{" "}
        <a href={plan.planPath} className={planLink}>
          Open the plan page
        </a>
      </p>
    );
  }

  return (
    <BlockFrame
      kind="plan"
      caption={title}
      href={null}
      aside={<StatusBadge family="Plan" state={status} aria-label={`Plan status: ${status}`} />}
      className={cn("max-w-[560px]", className)}
    >
      <div
        data-slot="plan-block"
        data-plan={plan.planId}
        data-state={status}
        className="flex flex-col gap-3 p-2.5"
      >
        {body}
        {error ? (
          <p role="alert" data-slot="plan-error" className="m-0 text-sm text-destructive">
            {error}
          </p>
        ) : null}
      </div>
      <footer
        data-slot="plan-foot"
        className="flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-border px-2.5 py-2 text-sm"
      >
        <a href={tabLink("steps")} className={planLink}>
          {stepCount} {stepCount === 1 ? "step" : "steps"}
        </a>
        <span aria-hidden="true" className="text-fg-muted">
          ·
        </span>
        <a href={tabLink("raw")} className={planLink}>
          Exactly what will run
        </a>
        <span aria-hidden="true" className="text-fg-muted">
          ·
        </span>
        <a href={tabLink("touches")} className={planLink}>
          What it touches
        </a>
        {status !== "pending" ? (
          <>
            <span aria-hidden="true" className="text-fg-muted">
              ·
            </span>
            <a href={tabLink("history")} className={planLink}>
              History
            </a>
          </>
        ) : null}
        <a href={plan.planPath} className={cn(planLink, "ml-auto")}>
          Open the plan
          <span className="sr-only">: {plan.planId}</span>
        </a>
      </footer>
    </BlockFrame>
  );
}

export interface PlanRowProps {
  plan: PlanRowPayload;
  /** The plan's current status, when read; else the payload's. */
  status?: PlanStatus;
  /** Called when the row opens, so the page can read the plan it expands into. */
  onOpen?: () => void;
  /** What the row expands to: the full block, once the page has the plan. */
  children?: ReactNode;
  className?: string;
}

/** A further plan of a turn, folded to one line: id, title, target, state and Open. */
export function PlanRow({ plan, status, onOpen, children, className }: PlanRowProps) {
  const [open, setOpen] = useState(false);
  return (
    <div
      data-slot="plan-row"
      data-plan={plan.planId}
      className={cn(
        "min-w-0 max-w-full overflow-hidden rounded-md border border-border-strong bg-bg-panel",
        className,
      )}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 px-2.5 py-1.5 text-sm">
        <span className="mono font-semibold">{plan.planId}</span>
        <span className="min-w-0 font-semibold [overflow-wrap:anywhere]">{plan.title}</span>
        <span className="min-w-0 text-fg-muted">
          {plan.target.name}
          {plan.target.vmid !== null ? ` (VMID ${plan.target.vmid})` : ""}
        </span>
        <StatusBadge
          family="Plan"
          state={status ?? plan.status}
          aria-label={`Plan status: ${status ?? plan.status}`}
        />
        <button
          type="button"
          aria-expanded={open}
          onClick={() => {
            if (!open) onOpen?.();
            setOpen(!open);
          }}
          className="ml-auto inline-flex h-7 items-center rounded-md border border-border-strong bg-bg-button px-2.5 font-medium text-fg outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          {open ? "Close" : "Open"}
          <span className="sr-only"> {plan.planId}</span>
        </button>
      </div>
      {open ? (
        <div data-slot="plan-row-body" className="border-t border-border p-2">
          {children ?? (
            <p className="m-0 px-1 text-sm text-fg-muted">
              <a href={plan.planPath} className={planLink}>
                Open the plan page
              </a>
            </p>
          )}
        </div>
      ) : null}
    </div>
  );
}

/**
 * A destructive plan in chat: the amber band (drawn by the plan card's own band), the title, the
 * target, the first line of what is lost, and a link. No approve control: a destructive plan is
 * approved only where the whole card is in view.
 */
export function PlanBlockCompact({
  plan,
  className,
}: {
  plan: PlanCompactPayload;
  className?: string;
}) {
  return (
    <BlockFrame
      kind="plan"
      caption={plan.title}
      href={plan.planPath}
      className={cn("max-w-[560px]", className)}
    >
      <div data-slot="plan-block-compact" data-plan={plan.planId} className="flex flex-col">
        <PlanBand
          action={plan.action}
          targetName={plan.target.name}
          lossSummary=""
          text={plan.title}
        />
        <div className="flex flex-col gap-1.5 p-2.5 text-sm">
          <p className="m-0 flex flex-wrap items-center gap-x-2">
            <span className="mono font-semibold">{plan.planId}</span>
            <StatusBadge
              family="Plan"
              state={plan.status}
              aria-label={`Plan status: ${plan.status}`}
            />
            <span className="text-fg-muted">{targetText(plan.target)}</span>
          </p>
          <p className="m-0">{plan.loss}</p>
          <p className="m-0">
            <span className="font-semibold">Destructive.</span> Review and approve on the plan page.{" "}
            <a href={plan.planPath} className={planLink}>
              Open the plan page
              <span className="sr-only"> for {plan.planId}</span>
            </a>
          </p>
        </div>
      </div>
    </BlockFrame>
  );
}
