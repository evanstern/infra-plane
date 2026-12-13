import { useEffect, useId, useRef, useState } from "react";
import { cn } from "../../lib/utils";

export interface ApproveGuardProps {
  destructive: boolean;
  /** What the plan acts on, for example "demo-db (VMID 9002)". */
  target: string;
  /** What the operator loses, as a phrase that follows "loses": "all changes since snapshot x". */
  lossSummary: string;
  /** The plan version the operator is looking at. Approve sends exactly this. */
  planVersion: number;
  status: string;
  expiresAt: string;
  /** The route or plan this guard belongs to. A new scope resets the guard. */
  scope: string;
  approveLabel?: string;
  busy?: boolean;
  /**
   * Why Approve is disabled, in text, while the caller's own condition is unmet (the chat block:
   * a plan with a warning goes to the plan page). Set means disabled; it is shown under the buttons.
   */
  blockedReason?: string;
  /** The global cmd+Enter shortcut; off in a chat block, where several guards share a page. */
  shortcut?: boolean;
  onApprove: (planVersion: number) => void;
  onReject?: () => void;
}

/**
 * The two-step approve guard (FR-014, plan.md "Approve guard behaviour").
 *
 * A destructive plan needs step 1, an acknowledgement of the loss, before step 2, the amber
 * approve button, is enabled. Both steps are native controls, so the keyboard reaches them: Space
 * toggles the checkbox; Enter or Space activates the button. The global cmd+Enter shortcut does
 * nothing on a destructive plan. The acknowledgement resets when the plan version, status, expiry
 * or scope changes. This is friction in the UI only: the gate stays the enforcement point.
 */
export function ApproveGuard({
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
  onApprove,
  onReject,
}: ApproveGuardProps) {
  const [acknowledged, setAcknowledged] = useState(false);
  const checkId = useId();
  const label = approveLabel ?? "Approve";

  // Reset during render, keyed on everything the acknowledgement was given against.
  const seen = `${scope}|${planVersion}|${status}|${expiresAt}`;
  const [seenKey, setSeenKey] = useState(seen);
  if (seenKey !== seen) {
    setSeenKey(seen);
    setAcknowledged(false);
  }

  const canApprove = !busy && !blockedReason && (!destructive || acknowledged);

  // The shortcut handler reads the latest values through a ref, so it is bound once.
  const latest = useRef({ canApprove, destructive, planVersion, onApprove });
  latest.current = { canApprove, destructive, planVersion, onApprove };
  useEffect(() => {
    if (!shortcut) return;
    const onKey = (event: KeyboardEvent) => {
      const s = latest.current;
      if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return;
      // No single key press approves a destructive plan.
      if (s.destructive || !s.canApprove) return;
      event.preventDefault();
      s.onApprove(s.planVersion);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shortcut]);

  return (
    <div
      data-slot="approve-guard"
      data-destructive={destructive ? "true" : undefined}
      className="flex flex-col gap-3 border-t border-border pt-4"
    >
      {destructive ? (
        <>
          <ol className="flex flex-col gap-1.5 text-sm font-semibold">
            <li className="flex items-center gap-2">
              <StepNumber n={1} active={!acknowledged} />
              Acknowledge the loss
              {acknowledged ? <span className="ml-auto font-medium text-fg-ok">done</span> : null}
            </li>
            <li className="flex items-center gap-2">
              <StepNumber n={2} active={acknowledged} />
              Approve
            </li>
          </ol>
          <div className="flex items-start gap-2 rounded-md border border-border bg-bg-panel px-2.5 py-2 text-sm">
            <input
              id={checkId}
              type="checkbox"
              checked={acknowledged}
              onChange={(e) => setAcknowledged(e.target.checked)}
              className="mt-0.5 size-4 shrink-0 accent-bg-primary"
            />
            <label htmlFor={checkId}>
              I understand {target} loses {lossSummary}
            </label>
          </div>
        </>
      ) : null}
      <div className="flex gap-2">
        <button
          type="button"
          disabled={!canApprove}
          onClick={() => onApprove(planVersion)}
          className={cn(
            "inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-md border px-3 text-base font-medium outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:border-border disabled:bg-bg-disabled disabled:text-fg-disabled",
            destructive
              ? "border-pill-warn-bg bg-pill-warn-bg text-pill-warn-fg"
              : "border-bg-primary bg-bg-primary text-fg-on-primary",
          )}
        >
          {label}
          {destructive || !shortcut ? null : (
            <kbd className="rounded-xs border border-fg-on-primary px-1 text-micro">⌘↵</kbd>
          )}
        </button>
        {onReject ? (
          <button
            type="button"
            disabled={busy}
            onClick={onReject}
            className="inline-flex h-8 flex-1 items-center justify-center rounded-md border border-border-strong bg-bg-button px-3 text-base font-medium text-fg outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:text-fg-disabled"
          >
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

function StepNumber({ n, active }: { n: number; active: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex size-[18px] items-center justify-center rounded-full text-micro",
        active ? "bg-pill-warn-bg text-pill-warn-fg" : "bg-pill-ok-bg text-pill-ok-fg",
      )}
    >
      {n}
    </span>
  );
}
