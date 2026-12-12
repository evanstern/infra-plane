import type { CSSProperties } from "react";
import { Link } from "react-router";
import { findState, pillToken } from "../../lib/states";
import { cn } from "../../lib/utils";
import { StateIcon } from "./icons";

/** The wire's family names (contracts `coverage.ts`) mapped to the state table's families. */
const WIRE_FAMILIES: Readonly<Record<string, string>> = {
  coverage: "Coverage",
  check: "Check",
  "backup-flag": "Backup flag",
  verification: "Verification",
  "restore-proof": "Restore proof",
  expiry: "Expiry",
};

/** The accessible name and tooltip of a cell: "Backed up: no backup (reason)". */
export function coverageCellText(column: string, label: string, reason?: string | null): string {
  return reason ? `${column}: ${label} (${reason})` : `${column}: ${label}`;
}

/**
 * One cell of the coverage matrix (additions 4.5): a compact pill, the icon only, centred in the
 * cell. The label is in the accessible name and the tooltip. The cell is a link to the tab that
 * explains it. A highlighted cell gains a 2 px outline in `--ring`.
 */
export function CoverageCell({
  column,
  family,
  state,
  label,
  href,
  reason,
  highlight,
}: {
  column: string;
  family: string;
  state: string;
  label: string;
  href: string;
  reason?: string | null;
  highlight?: boolean;
}) {
  const familyName = WIRE_FAMILIES[family] ?? family;
  const entry = findState(familyName, state);
  const base = pillToken(entry?.hue ?? "neutral", entry?.rung ?? "pale");
  const text = coverageCellText(column, label, reason);
  const style = {
    backgroundColor: `var(--${base}-bg)`,
    color: `var(--${base}-fg)`,
    borderColor: entry?.dashed ? "var(--pill-border)" : "transparent",
    "--mk": `var(--${base}-bg)`,
  } as CSSProperties;
  return (
    <Link
      to={href}
      aria-label={text}
      title={text}
      data-slot="coverage-cell"
      data-highlight={highlight ? "true" : undefined}
      className={cn(
        "mx-auto flex size-7 items-center justify-center rounded-md outline-none hover:bg-bg-hover focus-visible:ring-2 focus-visible:ring-ring",
        highlight && "outline-2 outline-ring",
      )}
    >
      <span
        data-slot="coverage-pill"
        data-family={entry?.family ?? familyName}
        data-state={state}
        data-hue={entry?.hue ?? "neutral"}
        data-rung={entry?.rung ?? "pale"}
        style={style}
        className="inline-flex h-5 w-6 items-center justify-center rounded-full border"
      >
        <StateIcon icon={entry?.icon ?? "CircleHelp"} className="size-[13px]" />
      </span>
    </Link>
  );
}
