import type { ToolStepView } from "@infra-plane/contracts";
import { ChevronRight, TriangleAlert } from "lucide-react";
import { useId, useState } from "react";
import { formatClock, useTimeFormat } from "../../lib/format";
import { formatJson } from "../../lib/format-json";
import { cn } from "../../lib/utils";
import { StatusBadge } from "./status-badge";

/** One tool call of a turn, in the shape the stream and the answer record carry it. */
export type ToolStep = ToolStepView;

/** "14 ms" under a second, "1.3 s" above; empty while the call runs and has no time. */
export function formatToolDuration(ms: number | null): string {
  if (ms === null) return "";
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
}

/** The arguments as one line of JSON; a call with none reads as `{}`. */
const argumentsText = (value: unknown): string => {
  if (value === undefined || value === null) return "{}";
  try {
    return JSON.stringify(value) ?? "{}";
  } catch {
    return "{}";
  }
};

/** The same arguments, formatted, for the row's title (the full text on hover). */
const argumentsTitle = (value: unknown): string => {
  if (value === undefined || value === null) return "{}";
  try {
    return formatJson(value) || "{}";
  } catch {
    return "{}";
  }
};

/** The state table has no family for a tool call: running, succeeded and failed are Step states,
 * a refusal is the Audit outcome one. The pill carries the label, so state never rests on colour. */
const pillFamily = (state: ToolStep["state"]): string =>
  state === "refused" ? "Audit outcome" : "Step";

/**
 * One tool call (additions §4.10): number, capability id in mono, arguments in mono (cut to the
 * row, the full text in the title), time, the state as a pill, and a one-line result summary.
 * The chat tool set holds read operations only, so the row carries no effect mark.
 */
export function ToolRow({
  n,
  step,
  rawOpen = false,
  at,
  className,
}: {
  n: number;
  step: ToolStep;
  /** When the call happened (ISO), shown as a clock time; a run's calls carry no duration. */
  at?: string;
  /** Opens the "Raw result" disclosure at first render; it shows only when the step carries one. */
  rawOpen?: boolean;
  className?: string;
}) {
  const args = argumentsText(step.arguments);
  const timeFormat = useTimeFormat();
  const [raw, setRaw] = useState(rawOpen);
  const rawId = useId();
  return (
    <div
      data-slot="tool-row"
      data-state={step.state}
      className={cn("grid gap-x-2 gap-y-0.5 px-2.5 py-1.5 text-sm", className)}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <span className="text-fg-muted tabular-nums">{n}</span>
        <span className="mono font-medium">{step.operation}</span>
        <StatusBadge family={pillFamily(step.state)} state={step.state} />
        {at ? (
          <time dateTime={at} className="mono text-fg-muted tabular-nums">
            {formatClock(at, timeFormat)}
          </time>
        ) : null}
        {step.durationMs !== null ? (
          <span className="mono text-fg-muted tabular-nums">
            {formatToolDuration(step.durationMs)}
          </span>
        ) : null}
      </div>
      <p
        data-slot="tool-row-arguments"
        title={argumentsTitle(step.arguments)}
        className="mono m-0 min-w-0 truncate text-fg-muted"
      >
        {args}
      </p>
      {step.guard ? (
        <p
          data-slot="tool-row-guard"
          data-decision={step.guard.decision}
          className="m-0 flex min-w-0 flex-wrap items-center gap-x-2 text-sm"
        >
          <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-border bg-bg-sunken px-2 py-0.5 text-xs font-medium">
            <TriangleAlert className="size-3" aria-hidden="true" />
            {step.guard.decision === "block" ? "Held back" : "Flagged"}
          </span>
          <span className="min-w-0 [overflow-wrap:anywhere]">
            {step.guard.reasons.map((r) => r.message).join(" ")}
          </span>
        </p>
      ) : null}
      {step.summary ? (
        <p data-slot="tool-row-summary" className="m-0 min-w-0 [overflow-wrap:anywhere]">
          {step.summary}
        </p>
      ) : null}
      {step.rawResult ? (
        <div data-slot="tool-row-raw" data-open={raw ? "true" : "false"}>
          <button
            type="button"
            aria-expanded={raw}
            aria-controls={rawId}
            onClick={() => setRaw((o) => !o)}
            className="inline-flex min-h-6 items-center gap-1 rounded-sm text-sm text-fg-muted outline-none hover:text-fg focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ChevronRight
              aria-hidden="true"
              className={cn("size-3.5 transition-transform", raw && "rotate-90")}
            />
            Raw result
          </button>
          {raw ? (
            <pre
              id={rawId}
              data-slot="tool-row-raw-result"
              // The result is data, set as text; tabIndex lets the keyboard scroll a long one.
              // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must take focus
              tabIndex={0}
              className="mono m-0 mt-1 max-h-60 overflow-auto rounded-md border border-border bg-bg-sunken p-2 text-sm whitespace-pre-wrap [overflow-wrap:anywhere] outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {step.rawResult}
            </pre>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/**
 * The steps line under a turn (additions §4.10): one folded line, "3 tool calls", a disclosure
 * button (`aria-expanded`, `aria-controls`) that opens the tool rows in a sunken well. Nothing
 * shows for a turn without calls.
 */
export function StepsLine({
  steps,
  defaultOpen = false,
  className,
}: {
  steps: readonly ToolStep[];
  defaultOpen?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const listId = useId();
  if (steps.length === 0) return null;
  const running = steps.filter((s) => s.state === "running").length;
  const label = `${steps.length} tool ${steps.length === 1 ? "call" : "calls"}`;
  return (
    <div data-slot="steps" data-open={open ? "true" : "false"} className={cn("mb-2", className)}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((o) => !o)}
        className="inline-flex min-h-6 items-center gap-1 rounded-sm text-sm text-fg-muted outline-none hover:text-fg focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ChevronRight
          aria-hidden="true"
          className={cn("size-3.5 transition-transform", open && "rotate-90")}
        />
        <span>{label}</span>
        {running > 0 ? <span>{`, ${running} running`}</span> : null}
      </button>
      {open ? (
        <ol
          id={listId}
          data-slot="steps-list"
          className="m-0 mt-1 list-none divide-y divide-border rounded-md border border-border bg-bg-sunken p-0"
        >
          {steps.map((s, i) => (
            <li key={s.callId}>
              <ToolRow n={i + 1} step={s} />
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}
