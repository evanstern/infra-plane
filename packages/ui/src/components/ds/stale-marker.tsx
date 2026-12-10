import { History } from "lucide-react";
import { formatAgo } from "../../lib/format";
import { cn } from "../../lib/utils";

/** The text a stale marker shows: "last confirmed 5m ago", or "last confirmed never". */
export function lastConfirmedText(confirmedAt: string | null, nowMs: number): string {
  return `last confirmed ${confirmedAt ? formatAgo(confirmedAt, nowMs) : "never"}`;
}

/**
 * Marks data the system could not confirm just now (FR-018). Stale data offers no write actions;
 * the screens decide that. `nowMs` is passed in so a screen's one-second clock drives every marker
 * and a server render never reads the clock.
 */
export function StaleMarker({
  confirmedAt,
  nowMs,
  compact = false,
  className,
}: {
  confirmedAt: string | null;
  nowMs: number;
  /** Show the icon only. The time stays in the accessible name. */
  compact?: boolean;
  className?: string;
}) {
  const text = lastConfirmedText(confirmedAt, nowMs);
  if (compact) {
    return (
      <span
        data-slot="stale-marker"
        role="img"
        aria-label={text}
        title={text}
        className={cn("inline-flex items-center text-pill-stale-fg", className)}
      >
        <History aria-hidden="true" className="size-[13px] shrink-0" />
      </span>
    );
  }
  return (
    <span
      data-slot="stale-marker"
      title={text}
      className={cn(
        "inline-flex h-5 items-center gap-1 rounded-full border border-dashed border-pill-border bg-pill-stale-bg px-2 text-sm text-pill-stale-fg",
        className,
      )}
    >
      <History aria-hidden="true" className="size-[13px] shrink-0" />
      {text}
    </span>
  );
}
