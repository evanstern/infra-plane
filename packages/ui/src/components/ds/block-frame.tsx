import { Maximize2 } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "../../lib/utils";
import { CitationChip, type CitationChipProps } from "./citation-chip";

/** The cut a block reports: how many of how many were kept. */
export interface BlockCap {
  shown: number;
  total: number;
}

const count = (n: number): string => n.toLocaleString("en-US");

/**
 * The cap line (additions §4.12): "Showing 200 of 1,240 rows. Open the full page with this
 * filter." in --fg-muted, the link in --fg-accent. With no page to link, the sentence stops
 * after the numbers.
 */
export function CapLine({
  cap,
  unit,
  href,
}: {
  cap: BlockCap;
  /** "rows" or "lines". */
  unit: string;
  href?: string | null;
}) {
  return (
    <p data-slot="block-cap" className="m-0 text-sm text-fg-muted">
      {`Showing ${count(cap.shown)} of ${count(cap.total)} ${unit}.`}
      {href ? (
        <>
          {" "}
          <a href={href} className="text-fg-accent underline-offset-2 hover:underline">
            Open the full page with this filter.
          </a>
        </>
      ) : null}
    </p>
  );
}

/**
 * The frame every display block shares (additions §4.12): a kind label and caption, the body,
 * the cap line when the result was cut, the source as a citation chip, and "Open full size"
 * when a page shows the same data. A plain bordered region on --bg-panel, one column, not a
 * card. The caption is text the server or the model wrote; it is set as text.
 */
export function BlockFrame({
  kind,
  caption,
  children,
  cap,
  capUnit = "rows",
  href,
  source,
  aside,
  className,
}: {
  kind: string;
  caption: string;
  children: ReactNode;
  cap?: BlockCap | null;
  capUnit?: string;
  /** An app path to the page that shows the same data. */
  href?: string | null;
  source?: CitationChipProps;
  /** Something that sits at the end of the head, such as a state pill. */
  aside?: ReactNode;
  className?: string;
}) {
  return (
    <figure
      data-slot="display-block"
      data-kind={kind}
      aria-label={`${kind}: ${caption}`}
      className={cn(
        "m-0 min-w-0 max-w-full overflow-hidden rounded-md border border-border-strong bg-bg-panel",
        className,
      )}
    >
      <div className="flex min-w-0 items-baseline gap-2 border-b border-border px-2.5 py-1.5 text-sm">
        <span
          data-slot="block-kind"
          className="text-micro font-semibold tracking-wide text-fg-muted uppercase"
        >
          {kind}
        </span>
        <span data-slot="block-caption" className="min-w-0 font-semibold [overflow-wrap:anywhere]">
          {caption}
        </span>
        {aside ? <span className="ml-auto shrink-0 self-center">{aside}</span> : null}
      </div>
      <div data-slot="block-body" className="min-w-0">
        {children}
      </div>
      {cap || source || href ? (
        <figcaption className="grid gap-1.5 border-t border-border px-2.5 py-2 text-sm">
          {cap ? <CapLine cap={cap} unit={capUnit} href={href} /> : null}
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            {source ? (
              <span data-slot="block-source" className="inline-flex items-center gap-1.5">
                <span className="text-fg-muted">Source</span>
                <CitationChip {...source} />
              </span>
            ) : (
              <span />
            )}
            {href ? (
              <a
                href={href}
                data-slot="block-open"
                className="inline-flex items-center gap-1 font-medium whitespace-nowrap text-fg-accent underline-offset-2 hover:underline"
              >
                <Maximize2 aria-hidden="true" className="size-3" />
                Open full size
                <span className="sr-only">: {caption}</span>
              </a>
            ) : null}
          </div>
        </figcaption>
      ) : null}
    </figure>
  );
}
