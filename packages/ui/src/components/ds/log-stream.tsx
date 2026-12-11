import { observeElementRect, useVirtualizer } from "@tanstack/react-virtual";
import { ArrowDown, Check, Copy } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { formatClock, useTimeFormat } from "../../lib/format";
import { cn } from "../../lib/utils";

export interface LogLine {
  /** The line number the source gave. The stream numbers lines itself, from 1. */
  n?: number;
  step?: number;
  text: string;
  /** ISO time. The timestamp column shows only when a line carries one. */
  at?: string;
}

const ROW_PX = 20;
const NEAR_BOTTOM_PX = 24;

/** One line as plain text, for the copy action. */
export function lineText(line: LogLine, index: number): string {
  const step = line.step === undefined ? "" : `[step ${line.step + 1}] `;
  const at = line.at ? `${line.at} ` : "";
  return `${String(index + 1).padStart(4, " ")}  ${at}${step}${line.text}`;
}

/**
 * A raw log (FR-016): line numbers, optional timestamps, windowed rendering, and tail following.
 * The view follows new lines until the operator scrolls up; a tail indicator shows while the
 * stream runs, and "Jump to tail" resumes following. Text is set in Geist Mono.
 */
export function LogStream({
  lines,
  running = false,
  title = "Task log",
  emptyText = "Waiting for output...",
  maxHeight = 320,
  timeColumnPx,
  className,
}: {
  lines: readonly LogLine[];
  running?: boolean;
  /** Also the accessible name of the log region. */
  title?: string;
  emptyText?: string;
  maxHeight?: number;
  /** Width of the timestamp column; the default fits a time of day, a block with dates needs more. */
  timeColumnPx?: number;
  className?: string;
}) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [following, setFollowing] = useState(true);
  const [copied, setCopied] = useState(false);
  const timeFormat = useTimeFormat();
  const hasTime = lines.some((l) => l.at);

  const virtualizer = useVirtualizer({
    count: lines.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_PX,
    overscan: 12,
    // A window renders before the first measurement, and when a container reports no height
    // (a hidden tab, a test DOM), so the log is never empty while it has lines.
    initialRect: { width: 0, height: maxHeight },
    observeElementRect: (instance, cb) =>
      observeElementRect(instance, (rect) =>
        cb(rect.height === 0 ? { width: rect.width, height: maxHeight } : rect),
      ),
  });

  useEffect(() => {
    if (following && lines.length > 0)
      virtualizer.scrollToIndex(lines.length - 1, { align: "end" });
  }, [following, lines.length, virtualizer]);

  function onScroll() {
    const el = scrollRef.current;
    if (!el) return;
    setFollowing(el.scrollHeight - el.scrollTop - el.clientHeight <= NEAR_BOTTOM_PX);
  }

  function jumpToTail() {
    setFollowing(true);
    if (lines.length > 0) virtualizer.scrollToIndex(lines.length - 1, { align: "end" });
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(lines.map(lineText).join("\n"));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // The clipboard can be blocked; the lines stay selectable.
    }
  }

  const items = virtualizer.getVirtualItems();
  const cols = hasTime ? "grid-cols-[44px_76px_minmax(0,1fr)]" : "grid-cols-[44px_minmax(0,1fr)]";
  return (
    <div
      data-slot="log-stream"
      data-following={following ? "true" : "false"}
      className={cn("overflow-hidden rounded-lg border border-border bg-bg-panel", className)}
    >
      <div className="flex items-center gap-3 border-b border-border px-4 py-2 text-sm">
        <b className="font-semibold">{title}</b>
        <span className="text-fg-muted">
          {lines.length} {lines.length === 1 ? "line" : "lines"}
        </span>
        <div className="ml-auto flex items-center gap-3 text-fg-muted">
          {following ? null : (
            <button
              type="button"
              onClick={jumpToTail}
              className="inline-flex items-center gap-1 rounded-sm text-fg-accent outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              <ArrowDown aria-hidden="true" className="size-3.5" />
              Jump to tail
            </button>
          )}
          <button
            type="button"
            onClick={() => void copy()}
            disabled={lines.length === 0}
            className="inline-flex items-center gap-1 rounded-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50"
          >
            {copied ? (
              <Check aria-hidden="true" className="size-3.5" />
            ) : (
              <Copy aria-hidden="true" className="size-3.5" />
            )}
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
      </div>

      <div
        ref={scrollRef}
        role="log"
        aria-label={title}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable log must take focus so the keyboard can scroll it
        tabIndex={0}
        onScroll={onScroll}
        style={{ maxHeight }}
        className="mono overflow-auto bg-bg-sunken py-1.5 text-sm leading-5 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        {lines.length === 0 ? (
          <p className="px-4 text-fg-muted">{emptyText}</p>
        ) : (
          <div style={{ height: virtualizer.getTotalSize() }} className="relative w-full">
            {items.map((item) => {
              const line = lines[item.index];
              if (!line) return null;
              const last = item.index === lines.length - 1;
              return (
                <div
                  key={item.key}
                  data-slot="log-line"
                  data-index={item.index}
                  style={{
                    transform: `translateY(${item.start}px)`,
                    height: ROW_PX,
                    ...(hasTime && timeColumnPx
                      ? { gridTemplateColumns: `44px ${timeColumnPx}px 1fr` }
                      : {}),
                  }}
                  className={cn(
                    "absolute top-0 left-0 grid w-full pr-2 sm:pr-4",
                    cols,
                    last && running && "bg-bg-hover",
                  )}
                >
                  <span className="overflow-hidden pr-2 text-right text-fg-muted tabular-nums select-none sm:pr-3">
                    {item.index + 1}
                  </span>
                  {hasTime ? (
                    <span
                      data-slot="log-time"
                      title={line.at}
                      className="mono overflow-hidden whitespace-nowrap pr-2 text-fg-muted tabular-nums"
                    >
                      {line.at ? (
                        <time dateTime={line.at}>{formatClock(line.at, timeFormat)}</time>
                      ) : null}
                    </span>
                  ) : null}
                  <span className="truncate" title={line.text}>
                    {line.step === undefined ? "" : `[step ${line.step + 1}] `}
                    {line.text}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div
        data-slot="log-tail"
        className="mono flex items-center gap-2 border-t border-border bg-bg-sunken px-4 py-1.5 text-sm text-fg-muted"
      >
        {running ? (
          <>
            <span aria-hidden="true" className="inline-block h-3.5 w-2 bg-ic-accent" />
            <span>{following ? "following tail" : "paused"}</span>
            <span aria-hidden="true" className="relative h-0.5 flex-1 overflow-hidden bg-border">
              <i className="absolute inset-y-0 left-0 w-[30%] animate-pulse bg-ic-accent" />
            </span>
          </>
        ) : (
          <span>end of log</span>
        )}
      </div>
    </div>
  );
}
