import { ExternalLink } from "lucide-react";
import { HoverCard } from "radix-ui";
import { type CSSProperties, useState } from "react";
import { formatTime } from "~/lib/api";
import { useTimeFormat } from "~/lib/format";
import { findState, pillToken } from "~/lib/states";
import { cn } from "~/lib/utils";
import { StateIcon } from "./icons";
import { StatusBadge } from "./status-badge";

export type CitationState = "supported" | "unsupported" | "checking" | "stale";

export interface CitationChipProps {
  /** The handle the answer text uses, for example "runbook-7#2". */
  handle: string;
  state: CitationState;
  snippet: string;
  source: string;
  version: string;
  /** ISO time the source was last updated. */
  updatedAt: string;
  /** Link to the original document. */
  href?: string;
  openDelay?: number;
  closeDelay?: number;
  className?: string;
}

/**
 * An inline citation (FR-017, ADR-0010): the handle plus one of four states. Hovering the chip or
 * focusing it with the keyboard opens a card with the snippet, source, version and last-updated
 * time, a stale badge when the source changed, and a link to the original.
 * No product screen consumes this yet; the cited-answer slice will.
 */
export function CitationChip({
  handle,
  state,
  snippet,
  source,
  version,
  updatedAt,
  href,
  openDelay = 150,
  closeDelay = 100,
  className,
}: CitationChipProps) {
  // The hover card renders in a portal, outside any themed frame. It copies the trigger's theme.
  const timeFormat = useTimeFormat();
  const [theme, setTheme] = useState<string | undefined>(undefined);
  const entry = findState("Citation", state);
  if (!entry) return null;
  const base = pillToken(entry.hue, entry.rung);
  const dashed = state === "checking" || state === "stale";
  const style = {
    backgroundColor: `var(--${base}-bg)`,
    color: `var(--${base}-fg)`,
    borderColor: dashed ? "var(--pill-border)" : "transparent",
    "--mk": `var(--${base}-bg)`,
  } as CSSProperties;
  return (
    <HoverCard.Root openDelay={openDelay} closeDelay={closeDelay}>
      <HoverCard.Trigger asChild>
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
          className={cn(
            "mono mx-px inline-flex h-[18px] items-center gap-[3px] rounded-full border py-0 pr-1.5 pl-1 align-[2px] text-micro leading-none font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1",
            dashed && "border-dashed",
            state === "unsupported" && "line-through",
            className,
          )}
        >
          <StateIcon icon={entry.icon} className="size-3 shrink-0" />
          {handle}
          <span className="sr-only">{state}</span>
        </button>
      </HoverCard.Trigger>
      <HoverCard.Portal>
        <HoverCard.Content
          data-theme={theme}
          sideOffset={6}
          className="z-50 flex w-[340px] max-w-[90vw] flex-col gap-3 rounded-lg border border-border-strong bg-bg-panel p-4 text-base text-fg shadow-pop"
        >
          <div className="flex items-center gap-2">
            <StatusBadge family="Citation" state={state} />
            <span className="mono text-sm text-fg-muted">{handle}</span>
          </div>
          <blockquote className="mono m-0 rounded-md border border-border bg-bg-sunken px-2.5 py-2 text-sm whitespace-pre-wrap">
            {snippet}
          </blockquote>
          <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1.5 text-sm">
            <dt className="text-fg-muted">Source</dt>
            <dd className="mono break-all">{source}</dd>
            <dt className="text-fg-muted">Version</dt>
            <dd className="mono">{version}</dd>
            <dt className="text-fg-muted">Last updated</dt>
            <dd className="mono">{formatTime(updatedAt, timeFormat)}</dd>
          </dl>
          {state === "stale" ? (
            <p className="flex items-center gap-1.5 text-sm text-fg-muted">
              <StatusBadge family="Marker" state="stale-data" />
              The source changed after this answer cited it.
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
        </HoverCard.Content>
      </HoverCard.Portal>
    </HoverCard.Root>
  );
}
