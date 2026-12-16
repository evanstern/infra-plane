import type { ApprovalView, PlanPayload, PlanRawChange, PlanStatus } from "@infra-plane/contracts";
import { type ReactNode, useState } from "react";
import { formatTime, useTimeFormat } from "../../lib/format";
import { cn } from "../../lib/utils";
import { ActorTag, toActorTag } from "./actor-tag";
import { BlastRadiusList } from "./blast-radius-list";
import { BlockFrame } from "./block-frame";
import { ApprovedBand, PlanActions } from "./plan-actions";
import { formatRemaining, PlanBand, RawChangeSection } from "./plan-card";
import { PlanPreviews } from "./plan-previews";
import { StatusBadge } from "./status-badge";

export type PlanFull = Extract<PlanPayload, { variant: "full" }>;
export type PlanRowPayload = Extract<PlanPayload, { variant: "row" }>;
export type PlanCompactPayload = Extract<PlanPayload, { variant: "compact" }>;

const targetText = (t: { name: string; vmid: number | null; node: string | null }) =>
  `${t.name}${t.vmid !== null ? ` (VMID ${t.vmid})` : ""}${t.node !== null ? ` on node ${t.node}` : ""}`;

const planLink = "font-medium text-fg-accent underline-offset-2 hover:underline";

/** Who decided, as the settled line says it. */
function SettledLine({
  planId,
  approval,
  status,
  planPath,
}: {
  planId: string;
  approval: ApprovalView | null | undefined;
  status: PlanStatus;
  planPath: string;
}) {
  const timeFormat = useTimeFormat();
  if (!approval) {
    return (
      <p data-slot="plan-settled" className="m-0 border-t border-border pt-3 text-sm text-fg-muted">
        This plan is {status}.{" "}
        <a href={planPath} className={planLink}>
          Open the plan page
        </a>
      </p>
    );
  }
  const where =
    approval.via === "chat"
      ? "in chat"
      : approval.via === "runbook-run"
        ? "with the runbook run's approval"
        : "on the plan page";
  const approved = approval.decision === "approve";
  return (
    <p
      data-slot="plan-settled"
      data-decision={approval.decision}
      className="m-0 flex flex-wrap items-center gap-x-1.5 gap-y-1 border-t border-border pt-3 text-sm"
    >
      <ActorTag kind="operator" name={approval.operator.displayName} />
      <span>
        {approved ? "approved" : "rejected"} {planId} version {approval.planVersion} {where}, at{" "}
        {formatTime(approval.decidedAt, timeFormat)}.
      </span>
      {!approved ? <span className="text-fg-muted">Nothing ran.</span> : null}
    </p>
  );
}

export interface PlanBlockProps {
  /** The full payload of the turn's first plan. */
  plan: PlanFull;
  /** The plan as it stands now, when the page has read it (a reload, or after a decision). */
  current?: {
    status: PlanStatus;
    version: number;
    approval: ApprovalView | null;
    rawChange?: PlanRawChange;
  } | null;
  nowMs: number;
  busy?: boolean;
  /** A refusal from the last decision, as text. */
  error?: string | null;
  /** Approve only; it sends exactly the version the block showed. */
  onApprove: (planVersion: number) => void;
  /** Approve, then apply (ADR-0130). Absent: the block offers Approve only. */
  onApproveAndRun?: (planVersion: number) => void;
  /** Run an approved plan nothing has applied. */
  onRun?: () => void;
  /** Why the apply half of Approve and run was refused; the band shows it. */
  runRefusal?: string | null;
  onReject: () => void;
  className?: string;
}

/**
 * The plan in chat (SPEC 8.2): the plan card's sections in one column, with the raw change
 * collapsed to its first lines. Approve is enabled without opening the raw change (ADR-0080); the
 * gate stays the enforcement point. A decided plan shows who decided which version, where and when.
 * A plan that is not destructive can be approved and run here (ADR-0130); an approved one nothing
 * has applied shows the band with Run now.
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
  const raw = current?.rawChange ?? plan.rawChange;
  const live = status === "pending" || status === "approved";
  const remaining = Date.parse(plan.expiresAt) - nowMs;
  return (
    <BlockFrame
      kind="plan"
      caption={plan.title}
      href={plan.planPath}
      className={cn("max-w-[560px]", className)}
    >
      <div data-slot="plan-block" data-plan={plan.planId} className="flex flex-col gap-3 p-2.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          <span className="mono font-semibold">{plan.planId}</span>
          <StatusBadge family="Plan" state={status} aria-label={`Plan status: ${status}`} />
          <span className="text-fg-muted">proposed by</span>
          <ActorTag {...toActorTag(plan.proposedBy)} />
          <span className="text-fg-muted">via assistant</span>
          {live ? (
            <span className="text-fg-muted">
              expires {formatTime(plan.expiresAt, timeFormat)} (
              {nowMs > 0 ? formatRemaining(remaining) : "..."} left)
            </span>
          ) : null}
        </div>
        <section className="flex flex-col gap-1 text-sm">
          <h3 className="m-0 text-sm font-semibold text-fg-muted">Target</h3>
          <p className="m-0">{targetText(plan.target)}</p>
          <p className="m-0 rounded-md bg-bg-sunken p-2 font-medium">
            Expected result: {plan.expectedResult}
          </p>
        </section>
        <section className="text-sm">
          <h3 className="m-0 mb-1 text-sm font-semibold text-fg-muted">Steps</h3>
          <ol className="m-0 list-none divide-y divide-border rounded-md border border-border p-0">
            {plan.steps.map((s) => (
              <li key={s.index} className="px-2.5 py-1.5">
                <span className="font-medium">Step {s.index + 1}:</span>{" "}
                <span className="mono">{s.kind}</span>
              </li>
            ))}
          </ol>
        </section>
        {plan.blastRadius ? <BlastRadiusList radius={plan.blastRadius} collapseAfter={5} /> : null}
        {plan.previews && plan.previews.length > 0 ? (
          <PlanPreviews previews={plan.previews} />
        ) : null}
        <RawChangeSection
          raw={raw}
          mode="collapsed"
          source="Read from the stored plan, not from the assistant's words."
        />
        {status === "pending" ? (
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
              {...(plan.warnings && plan.warnings.length > 0
                ? {
                    blockedReason: `This plan has a warning (${plan.warnings.map((w) => w.code).join(", ")}). Open the plan page to approve it.`,
                  }
                : {})}
              {...(onApproveAndRun ? { onApproveAndRun } : {})}
              onApprove={onApprove}
              onReject={onReject}
            />
            <p className="m-0 text-sm text-fg-muted">
              Approving sends version {version}, the one shown. Approve and run applies it right
              after; Approve only leaves it to run later.
            </p>
          </>
        ) : (
          <>
            <SettledLine
              planId={plan.planId}
              approval={current?.approval}
              status={status}
              planPath={plan.planPath}
            />
            {status === "approved" ? (
              <ApprovedBand
                expiresAt={plan.expiresAt}
                nowMs={nowMs}
                busy={busy}
                {...(onRun && !plan.destructive ? { onRun } : { runHref: plan.planPath })}
                refusal={runRefusal ?? null}
              />
            ) : null}
          </>
        )}
        {error ? (
          <p role="alert" data-slot="plan-error" className="m-0 text-sm text-destructive">
            {error}
          </p>
        ) : null}
      </div>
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
