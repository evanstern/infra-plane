import { ExternalLink } from "lucide-react";
import { HoverCard, Popover } from "radix-ui";
import { type CSSProperties, useRef, useState } from "react";
import { formatTime } from "~/lib/api";
import { useTimeFormat } from "~/lib/format";
import { findState, pillToken } from "~/lib/states";
import { cn } from "~/lib/utils";
import { StateIcon } from "./icons";
import { StatusBadge } from "./status-badge";

export type CitationState = "supported" | "unsupported" | "checking" | "stale" | "not-verified";

/** A document is read from an index; a live source is read at the moment of the question. */
export type CitationKind = "document" | "live";

/** What the freshness call said about this citation (FR-025). Null or omitted: nothing known yet. */
export interface ChipFreshness {
  state: "fresh" | "stale" | "unknown" | "as-of";
  cited: string;
  /** The source's current version; null when it cannot say. */
  current: string | null;
  /** "as-indexed" adds "as indexed" to the current-version line. */
  basis?: "exact" | "as-indexed" | "live" | null;
}

export interface CitationChipProps {
  /** The handle the answer text uses, for example "runbook-7#2". */
  handle: string;
  state: CitationState;
  snippet: string;
  source: string;
  /** The version the answer cited. Null or empty shows "version unknown" (FR-025). */
  version: string | null;
  /** "live" shows the time as "as of"; "document" shows it as "as indexed". Omitted: plain time. */
  kind?: CitationKind;
  /** ISO time the source was last updated. */
  updatedAt: string;
  /** Link to the original document. */
  href?: string;
  /** Called each time the hover card opens; the page loads freshness here. */
  onOpen?: () => void;
  freshness?: ChipFreshness | null;
  /** Display text for why a not-verified citation was not verified; shown only in that state. */
  reason?: string | null;
  openDelay?: number;
  closeDelay?: number;
  className?: string;
}

type CardProps = Pick<
  CitationChipProps,
  | "handle"
  | "state"
  | "snippet"
  | "source"
  | "version"
  | "kind"
  | "updatedAt"
  | "href"
  | "freshness"
  | "reason"
>;

const CARD_CLASS =
  "z-50 flex w-85 max-w-card flex-col gap-3 rounded-lg border border-border-strong bg-bg-panel p-4 text-base text-fg shadow-pop";

/** The card body, shared by the hover card and the popover so FR-025's fields cannot drift. */
function CitationCard({
  handle,
  state,
  snippet,
  source,
  version,
  kind,
  updatedAt,
  href,
  freshness,
  reason,
}: CardProps) {
  const timeFormat = useTimeFormat();
  return (
    <>
      <div className="flex items-center gap-2">
        <StatusBadge family="Citation" state={state} />
        <span className="mono text-sm text-fg-muted">{handle}</span>
      </div>
      <blockquote className="mono m-0 rounded-md border border-border bg-bg-sunken px-2.5 py-2 text-sm whitespace-pre-wrap">
        {snippet}
      </blockquote>
      {/* grid-cols-[max-content_1fr]: no grid-template token exists; plan-card.tsx uses the same. */}
      <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1.5 text-sm">
        <dt className="text-fg-muted">Source</dt>
        <dd className="mono break-all">{source}</dd>
        <dt className="text-fg-muted">Version</dt>
        <dd className="mono">{version?.trim() ? version : "version unknown"}</dd>
        <dt className="text-fg-muted">Last updated</dt>
        <dd className="mono">
          {kind === "live" ? "as of " : kind === "document" ? "as indexed " : ""}
          {formatTime(updatedAt, timeFormat)}
        </dd>
      </dl>
      {state === "not-verified" && reason ? (
        <p className="text-sm text-fg-muted" data-slot="not-verified-reason">
          Not verified: {reason}
        </p>
      ) : null}
      {freshness?.state === "stale" || freshness?.state === "unknown" ? (
        <dl
          data-slot="citation-freshness"
          // grid-cols-[max-content_1fr]: no grid-template token exists; plan-card.tsx uses the same.
          className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1.5 text-sm"
        >
          <dt className="text-fg-muted">Current version</dt>
          <dd className="mono" data-slot="current-version">
            {freshness.current?.trim() ? freshness.current : "version unknown"}
            {freshness.basis === "as-indexed" ? " (as indexed)" : ""}
          </dd>
        </dl>
      ) : null}
      {state === "stale" || freshness?.state === "stale" ? (
        <p className="flex items-center gap-1.5 text-sm text-fg-muted" data-slot="stale-note">
          <StatusBadge family="Marker" state="stale-data" />
          {freshness?.state === "stale"
            ? `The source changed after this answer cited it: ${freshness.cited} then, ${freshness.current} now.`
            : "The source changed after this answer cited it."}
        </p>
      ) : null}
      {freshness?.state === "as-of" ? (
        <p className="text-sm text-fg-muted" data-slot="as-of-note">
          Read live at answer time, as of {freshness.cited}.
        </p>
      ) : null}
      {href ? (
        <a
          href={href}
          className="inline-flex items-center gap-1 text-sm font-medium text-fg-accent"
        >
          Open original
          <ExternalLink aria-hidden="true" className="size-3.5" />
        </a>
      ) : null}
    </>
  );
}

/**
 * An inline citation (FR-017, ADR-0010): the handle plus one of four states. Hovering the chip
 * opens a card with the snippet, source, version and last-updated time, a stale badge when the
 * source changed, and a link to the original. Focus alone opens nothing. Enter, Space or a click
 * opens the same card as a modal, focus-trapped popover; Escape closes it and returns focus to
 * the chip (OC-6).
 * The conversation page (specs/007-cited-qa) is its consumer.
 */
export function CitationChip({
  handle,
  state,
  snippet,
  source,
  version,
  kind,
  updatedAt,
  href,
  onOpen,
  freshness,
  reason,
  openDelay = 150,
  closeDelay = 100,
  className,
}: CitationChipProps) {
  // The hover card renders in a portal, outside any themed frame. It copies the trigger's theme.
  const [theme, setTheme] = useState<string | undefined>(undefined);
  const [hoverOpen, setHoverOpen] = useState(false);
  const [popoverOpen, setPopoverOpen] = useState(false);
  // The hover card opens on pointer hover only: Radix also opens it on focus, so accept an open
  // request only while the pointer is over the trigger or the card.
  const pointerInside = useRef(false);
  const enter = () => {
    pointerInside.current = true;
  };
  const leave = () => {
    pointerInside.current = false;
  };
  const entry = findState("Citation", state);
  if (!entry) return null;
  const base = pillToken(entry.hue, entry.rung);
  const dashed = entry.dashed === true || state === "checking" || state === "stale";
  const style = {
    backgroundColor: `var(--${base}-bg)`,
    color: `var(--${base}-fg)`,
    borderColor: dashed ? "var(--pill-border)" : "transparent",
    "--mk": `var(--${base}-bg)`,
  } as CSSProperties;
  return (
    <Popover.Root
      modal
      open={popoverOpen}
      onOpenChange={(open) => {
        setPopoverOpen(open);
        if (open) onOpen?.();
      }}
    >
      <HoverCard.Root
        openDelay={openDelay}
        closeDelay={closeDelay}
        open={hoverOpen && !popoverOpen}
        onOpenChange={(open) => {
          if (open && !pointerInside.current) return;
          setHoverOpen(open);
          if (open) onOpen?.();
        }}
      >
        <HoverCard.Trigger asChild>
          <Popover.Trigger asChild>
            <button
              type="button"
              ref={(el) => {
                const found = el?.closest("[data-theme]")?.getAttribute("data-theme");
                if (found && found !== theme) setTheme(found);
              }}
              data-slot="citation-chip"
              data-state={state}
              data-rung={entry.rung}
              style={style}
              onPointerEnter={enter}
              onPointerLeave={leave}
              className={cn(
                // align-[2px]: a baseline nudge; no vertical-align token exists.
                "mono mx-px inline-flex h-4.5 items-center gap-0.75 rounded-full border py-0 pr-1.5 pl-1 align-[2px] text-micro leading-none font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1",
                dashed && "border-dashed",
                state === "unsupported" && "line-through",
                className,
              )}
            >
              <StateIcon icon={entry.icon} className="size-3 shrink-0" />
              {handle}
              <span className="sr-only">{entry.label}</span>
            </button>
          </Popover.Trigger>
        </HoverCard.Trigger>
        <HoverCard.Portal>
          <HoverCard.Content
            data-theme={theme}
            sideOffset={6}
            onPointerEnter={enter}
            onPointerLeave={leave}
            className={CARD_CLASS}
          >
            <CitationCard
              {...{
                handle,
                state,
                snippet,
                source,
                version,
                kind,
                updatedAt,
                href,
                freshness,
                reason,
              }}
            />
          </HoverCard.Content>
        </HoverCard.Portal>
      </HoverCard.Root>
      <Popover.Portal>
        <Popover.Content
          data-theme={theme}
          data-slot="citation-popover"
          aria-label={`Citation ${handle} details`}
          sideOffset={6}
          className={CARD_CLASS}
        >
          <CitationCard
            {...{
              handle,
              state,
              snippet,
              source,
              version,
              kind,
              updatedAt,
              href,
              freshness,
              reason,
            }}
          />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
