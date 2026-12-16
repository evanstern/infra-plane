import { Hourglass } from "lucide-react";
import { useEffect, useRef } from "react";
import { formatClock, useTimeFormat } from "../../lib/format";
import { cn } from "../../lib/utils";
import { ApproveGuard } from "./approve-guard";

// ADR-0130: a pending plan that is not destructive is offered "Approve and run" (two existing gate
// calls, in order, made by the screen), "Approve only" and "Reject". An approved plan nothing has
// applied shows a band with one button, Run now. A destructive plan keeps the two-step guard.

const primary =
  "inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-bg-primary bg-bg-primary px-3 text-base font-medium text-fg-on-primary outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:border-border disabled:bg-bg-disabled disabled:text-fg-disabled";
const secondary =
  "inline-flex h-8 items-center justify-center rounded-md border border-border-strong bg-bg-button px-3 text-base font-medium text-fg outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:text-fg-disabled";

export interface PlanActionsProps {
  destructive: boolean;
  /** What the plan acts on, for the destructive guard's acknowledgement. */
  target: string;
  lossSummary: string;
  /** The plan version on screen. Every decision sends exactly this. */
  planVersion: number;
  status: string;
  expiresAt: string;
  scope: string;
  /** The destructive guard's approve label ("Approve rollback"). */
  approveLabel?: string;
  busy?: boolean;
  /** Why the approving buttons are disabled, in text (a warning not yet accepted). */
  blockedReason?: string;
  /** The global cmd+Enter shortcut; off in a chat block, where several plans share a page. */
  shortcut?: boolean;
  /** Approve, then apply. Not offered for a destructive plan, nor where the screen cannot apply. */
  onApproveAndRun?: (planVersion: number) => void;
  /** Approve only; on a destructive plan, the guard's Approve. */
  onApprove: (planVersion: number) => void;
  onReject?: () => void;
}

/** The buttons of a pending plan. The main button of a plan that is not destructive runs it. */
export function PlanActions({
  destructive,
  target,
  lossSummary,
  planVersion,
  status,
  expiresAt,
  scope,
  approveLabel,
  busy = false,
  blockedReason,
  shortcut = true,
  onApproveAndRun,
  onApprove,
  onReject,
}: PlanActionsProps) {
  const canApprove = !busy && !blockedReason;
  // The shortcut handler reads the latest values through a ref, so it is bound once.
  const latest = useRef({ canApprove, planVersion, onApproveAndRun, onApprove });
  latest.current = { canApprove, planVersion, onApproveAndRun, onApprove };
  useEffect(() => {
    if (!shortcut || destructive) return;
    const onKey = (event: KeyboardEvent) => {
      const s = latest.current;
      if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey) || !s.canApprove) return;
      event.preventDefault();
      (s.onApproveAndRun ?? s.onApprove)(s.planVersion);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shortcut, destructive]);

  if (destructive) {
    return (
      <ApproveGuard
        destructive
        target={target}
        lossSummary={lossSummary}
        planVersion={planVersion}
        status={status}
        expiresAt={expiresAt}
        scope={scope}
        {...(approveLabel ? { approveLabel } : {})}
        busy={busy}
        {...(blockedReason ? { blockedReason } : {})}
        shortcut={shortcut}
        onApprove={onApprove}
        {...(onReject ? { onReject } : {})}
      />
    );
  }
  return (
    <div data-slot="plan-actions" className="flex flex-col gap-3 border-t border-border pt-4">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={!canApprove}
          onClick={() => (onApproveAndRun ?? onApprove)(planVersion)}
          className={cn(primary, "flex-1")}
        >
          {onApproveAndRun ? "Approve and run" : "Approve"}
          {shortcut ? (
            <kbd className="rounded-xs border border-fg-on-primary px-1 text-micro">⌘↵</kbd>
          ) : null}
        </button>
        {onApproveAndRun ? (
          <button
            type="button"
            disabled={!canApprove}
            onClick={() => onApprove(planVersion)}
            className={secondary}
          >
            Approve only
          </button>
        ) : null}
        {onReject ? (
          <button type="button" disabled={busy} onClick={onReject} className={secondary}>
            Reject
          </button>
        ) : null}
      </div>
      {blockedReason ? (
        <p data-slot="approve-blocked" className="m-0 text-sm text-fg-muted">
          {blockedReason}
        </p>
      ) : null}
    </div>
  );
}

/** When the approval lapses, in words: "Lapses at 17:26, in 14 min". */
export function lapseText(
  expiresAt: string,
  nowMs: number,
  timeFormat?: Parameters<typeof formatClock>[1],
): string {
  const at = formatClock(expiresAt, timeFormat).slice(0, 5);
  if (nowMs <= 0) return `Lapses at ${at}`;
  const minutes = Math.ceil((Date.parse(expiresAt) - nowMs) / 60000);
  return minutes <= 0 ? `Lapses at ${at}, now` : `Lapses at ${at}, in ${minutes} min`;
}

export interface ApprovedBandProps {
  expiresAt: string;
  nowMs: number;
  busy?: boolean;
  /** Run now. Absent where the viewer cannot run the plan; the band then only says so. */
  onRun?: () => void;
  /** Where Run now is, for a block that cannot run it itself. */
  runHref?: string;
  /** Why the apply half of "Approve and run" was refused; the approval stands. */
  refusal?: string | null;
  className?: string;
}

/** "Approved. Nothing has run yet.": one button, when the approval lapses, and a refusal's reason. */
export function ApprovedBand({
  expiresAt,
  nowMs,
  busy,
  onRun,
  runHref,
  refusal,
  className,
}: ApprovedBandProps) {
  const timeFormat = useTimeFormat();
  return (
    <div
      role="status"
      data-slot="approved-band"
      className={cn(
        "flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md bg-pill-info-bg px-4 py-3 text-pill-info-fg",
        className,
      )}
    >
      <Hourglass aria-hidden="true" className="size-5 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="m-0 font-semibold">Approved. Nothing has run yet.</p>
        <p className="m-0 text-sm">
          {onRun ? "The plan runs when you press Run now. " : ""}
          {lapseText(expiresAt, nowMs, timeFormat)}.
        </p>
        {refusal ? (
          <p data-slot="run-refusal" className="m-0 text-sm font-medium">
            It was not run: {refusal}
          </p>
        ) : null}
      </div>
      {onRun ? (
        <button type="button" disabled={busy} onClick={onRun} className={primary}>
          Run now
        </button>
      ) : runHref ? (
        <a href={runHref} className={cn(primary, "no-underline")}>
          Run it on the plan page
        </a>
      ) : null}
    </div>
  );
}
