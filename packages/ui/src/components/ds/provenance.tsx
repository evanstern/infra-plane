import { Popover } from "radix-ui";
import { type CSSProperties, useState } from "react";

import { formatTime, useTimeFormat } from "../../lib/format";
import { findState, pillToken } from "../../lib/states";
import { cn } from "../../lib/utils";
import { StateIcon } from "./icons";
import { StatusBadge } from "./status-badge";

/** Where a claim sentence stands on its sources (spec 069, ADR-0050). */
export type ProvenanceValue = "documented" | "observed" | "inferred";

const PROVENANCE_TITLE: Record<ProvenanceValue, string> = {
  documented: "Documented: a document says this",
  observed: "Observed: live state says this",
  inferred: "Inferred: the assistant reasoned this from the cited facts",
};

/**
 * The mark after a sentence's citation chips: the family icon in its pill colours, with a text
 * label for screen readers. The family lives in the state table, so icon, hue and rung cannot drift.
 */
export function ProvenanceMark({
  value,
  className,
}: {
  value: ProvenanceValue;
  className?: string;
}) {
  const entry = findState("Provenance", value);
  if (!entry) return null;
  const base = pillToken(entry.hue, entry.rung);
  const dashed = entry.dashed === true;
  const style = {
    backgroundColor: `var(--${base}-bg)`,
    color: `var(--${base}-fg)`,
    borderColor: dashed ? "var(--pill-border)" : "transparent",
  } as CSSProperties;
  return (
    <span
      data-slot="provenance-mark"
      data-state={value}
      data-rung={entry.rung}
      title={PROVENANCE_TITLE[value]}
      style={style}
      className={cn(
        // align-[2px]: a baseline nudge, as the citation chip uses; no vertical-align token exists.
        "mx-px inline-flex size-4.5 items-center justify-center rounded-full border align-[2px]",
        dashed && "border-dashed",
        className,
      )}
    >
      <StateIcon icon={entry.icon} className="size-3 shrink-0" />
      <span className="sr-only">{`${entry.label} (provenance)`}</span>
    </span>
  );
}

/** One side of a disagreement: the cited source's excerpt and where it came from. */
export interface DisagreementSide {
  handle: string;
  /** Source and title, for example `runbooks: demo-web restart`. */
  source: string;
  version: string | null;
  /** ISO time the source was last updated. */
  updatedAt: string;
  kind: "document" | "live";
  snippet: string;
}

export interface OrderedSide extends DisagreementSide {
  /** True only for the live side the answer followed (ADR-0007). */
  followed: boolean;
}

/**
 * The two sides in reading order (spec 069 D5). The live side comes first and is labelled
 * followed. With two documents the newer comes first and neither is followed. The model's order
 * (`a`, then `b`) breaks a tie, and when both sides are live.
 */
export function orderSides(
  a: DisagreementSide,
  b: DisagreementSide,
  live: string | null,
): [OrderedSide, OrderedSide] {
  const isLive = (s: DisagreementSide) => live !== null && s.handle === live && s.kind === "live";
  const sa: OrderedSide = { ...a, followed: isLive(a) };
  const sb: OrderedSide = { ...b, followed: isLive(b) };
  if (sa.followed !== sb.followed) return sa.followed ? [sa, sb] : [sb, sa];
  if (sa.followed && sb.followed) return [sa, sb];
  const ta = Date.parse(a.updatedAt);
  const tb = Date.parse(b.updatedAt);
  if (Number.isFinite(ta) && Number.isFinite(tb) && tb > ta) return [sb, sa];
  return [sa, sb];
}

function Side({ side }: { side: OrderedSide }) {
  const timeFormat = useTimeFormat();
  return (
    <section
      data-slot="disagreement-side"
      data-followed={side.followed ? "true" : "false"}
      aria-label={`${side.handle} excerpt`}
      className="flex min-w-0 flex-col gap-2 rounded-md border border-border p-3"
    >
      <h3 className="mono text-sm font-semibold">
        {side.handle}
        {side.followed ? (
          <span data-slot="followed-label" className="ml-2 font-sans text-fg-accent">
            Live state, followed
          </span>
        ) : null}
      </h3>
      <blockquote className="mono m-0 rounded-md border border-border bg-bg-sunken px-2.5 py-2 text-sm whitespace-pre-wrap">
        {side.snippet}
      </blockquote>
      {/* grid-cols-[max-content_1fr]: no grid-template token exists; the citation card uses the same. */}
      <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1.5 text-sm">
        <dt className="text-fg-muted">Source</dt>
        <dd className="mono break-all">{side.source}</dd>
        <dt className="text-fg-muted">Version</dt>
        <dd className="mono">{side.version?.trim() ? side.version : "version unknown"}</dd>
        <dt className="text-fg-muted">Last updated</dt>
        <dd className="mono">
          {side.kind === "live" ? "as of " : "as indexed "}
          {formatTime(side.updatedAt, timeFormat)}
        </dd>
      </dl>
    </section>
  );
}

/**
 * The disagreement view (spec 069 D5, ADR-0050): both excerpts side by side, live first and
 * labelled followed, or the newer document first with neither followed. It stacks on a narrow
 * screen.
 */
export function SourcesDisagree({
  a,
  b,
  live,
  className,
}: {
  a: DisagreementSide;
  b: DisagreementSide;
  live: string | null;
  className?: string;
}) {
  const [first, second] = orderSides(a, b, live);
  return (
    <div data-slot="sources-disagree" className={cn("flex flex-col gap-3", className)}>
      <p className="text-sm text-fg-muted">
        {first.followed
          ? "These sources disagree. The answer follows live state."
          : "These sources disagree. Neither is live; the newer is listed first."}
      </p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Side side={first} />
        <Side side={second} />
      </div>
    </div>
  );
}

/**
 * The `sources-disagree` mark after the chips. A button: Enter, Space or a click opens the
 * disagreement view as a popover; Escape closes it and returns focus to the mark.
 */
export function SourcesDisagreeMark({
  a,
  b,
  live,
}: {
  a: DisagreementSide;
  b: DisagreementSide;
  live: string | null;
}) {
  const entry = findState("Marker", "sources-disagree");
  const [theme, setTheme] = useState<string | undefined>(undefined);
  if (!entry) return null;
  const base = pillToken(entry.hue, entry.rung);
  const style = {
    backgroundColor: `var(--${base}-bg)`,
    color: `var(--${base}-fg)`,
    borderColor: "transparent",
  } as CSSProperties;
  return (
    <Popover.Root modal>
      <Popover.Trigger asChild>
        <button
          type="button"
          ref={(el) => {
            const found = el?.closest("[data-theme]")?.getAttribute("data-theme");
            if (found && found !== theme) setTheme(found);
          }}
          data-slot="sources-disagree-mark"
          data-state="sources-disagree"
          data-rung={entry.rung}
          style={style}
          title="Sources disagree: open both excerpts"
          className="mx-px inline-flex size-4.5 items-center justify-center rounded-full border align-[2px] outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1"
        >
          <StateIcon icon={entry.icon} className="size-3 shrink-0" />
          <span className="sr-only">{entry.label}</span>
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          data-theme={theme}
          data-slot="sources-disagree-popover"
          aria-label="Sources disagree"
          sideOffset={6}
          collisionPadding={8}
          className="z-50 w-[min(44rem,calc(100vw-1rem))] max-h-[80vh] overflow-y-auto rounded-lg border border-border-strong bg-bg-panel p-4 text-base text-fg shadow-pop"
        >
          <div className="mb-3 flex items-center gap-2">
            <StatusBadge family="Marker" state="sources-disagree" />
          </div>
          <SourcesDisagree a={a} b={b} live={live} />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
