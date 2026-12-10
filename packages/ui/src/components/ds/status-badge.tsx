import type { CSSProperties } from "react";
import { findState, pillToken, type StateEntry } from "../../lib/states";
import { cn } from "../../lib/utils";
import { StateIcon } from "./icons";
import { StaleMarker } from "./stale-marker";

const warned = new Set<string>();

/** The neutral entry rendered for a value the state table does not know. */
function fallbackEntry(family: string, state: string): StateEntry {
  const key = `${family}:${state}`;
  if (import.meta.env.DEV && !warned.has(key)) {
    warned.add(key);
    // A state the table lacks is a bug in the caller or a new server value: surface it.
    console.warn(`StatusBadge: unknown state "${state}" in family "${family}"`);
  }
  return {
    family: family as StateEntry["family"],
    state,
    label: state.trim() === "" ? "unknown" : state,
    icon: "CircleHelp",
    hue: "neutral",
    rung: "pale",
  };
}

export interface StaleProps {
  confirmedAt: string | null;
  nowMs: number;
}

/**
 * One status pill: the icon, the label and the rung all come from the state table (FR-011).
 * Icon and label always show together, so state never rests on colour alone.
 * With `stale`, the pill takes a dashed outline and carries the stale marker.
 */
export function StatusBadge({
  family,
  state,
  stale,
  detail,
  count,
  className,
  ...rest
}: {
  family: string;
  state: string;
  stale?: StaleProps;
  /** Extra text after the label, for example the lock name: renders `label: detail`. */
  detail?: string;
  /** A tally: renders `N label`, for a row that counts items by state. */
  count?: number;
  className?: string;
  "aria-label"?: string;
}) {
  const entry = findState(family, state) ?? fallbackEntry(family, state);
  const base = pillToken(entry.hue, entry.rung);
  const detailText = detail?.trim() ? detail.trim() : undefined;
  const dashed = entry.dashed === true || stale !== undefined;
  const style = {
    backgroundColor: `var(--${base}-bg)`,
    color: `var(--${base}-fg)`,
    borderColor: dashed ? "var(--pill-border)" : "transparent",
    "--mk": `var(--${base}-bg)`,
  } as CSSProperties;
  return (
    <span className="inline-flex items-center gap-1">
      <span
        data-slot="status-badge"
        data-family={entry.family}
        data-state={entry.state}
        data-hue={entry.hue}
        data-rung={entry.rung}
        data-stale={stale ? "true" : undefined}
        style={style}
        className={cn(
          "inline-flex h-5 items-center gap-1 rounded-full border py-0 pr-2 pl-1.5 text-sm leading-none font-semibold whitespace-nowrap",
          dashed && "border-dashed",
          entry.hue === "warn" && "text-micro tracking-wide uppercase",
          className,
        )}
        {...rest}
      >
        <StateIcon icon={entry.icon} className="size-[13px] shrink-0" />
        {count !== undefined ? `${count} ` : ""}
        {detailText ? `${entry.label}: ${detailText}` : entry.label}
      </span>
      {stale ? <StaleMarker compact confirmedAt={stale.confirmedAt} nowMs={stale.nowMs} /> : null}
    </span>
  );
}
