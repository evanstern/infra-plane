import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { formatClock, useTimeFormat } from "../../lib/format";
import { cn } from "../../lib/utils";
import { JsonBlock } from "./json-block";
import { StatusBadge } from "./status-badge";
import type { ToolStep } from "./tool-steps";
import { ToolRow } from "./tool-steps";

/** One tool call of an agent run, as the run page shows it (SPEC §10). */
export interface RunToolCall {
  /** The capability id, for example `get_vm`. */
  name: string;
  arguments: Record<string, unknown>;
  /** A short result summary; null while the call has not completed. */
  summary: string | null;
  /** When the call started (ISO). */
  at: string;
  /** The stored raw result, when the runtime kept one. */
  raw?: string;
}

/**
 * A run's tool call as a tool row (additions §4.10): number, capability id, arguments, clock
 * time, state pill, result summary and an expandable raw result. A call without a summary has not
 * completed and shows as running. The run's own tool calls carry no effect mark: a write is a plan.
 */
export function RunToolRow({
  n,
  call,
  rawOpen,
  className,
}: {
  n: number;
  call: RunToolCall;
  rawOpen?: boolean;
  className?: string;
}) {
  const step: ToolStep = {
    callId: `run-call-${n}`,
    operation: call.name,
    arguments: call.arguments,
    state: call.summary === null ? "running" : "succeeded",
    durationMs: null,
    summary: call.summary,
    handle: null,
    ...(call.raw ? { rawResult: call.raw } : {}),
  };
  return (
    <ToolRow
      n={n}
      step={step}
      at={call.at}
      {...(rawOpen === undefined ? {} : { rawOpen })}
      {...(className === undefined ? {} : { className })}
    />
  );
}

/** The runtime's raw answer as a value to format: parsed when it is JSON, else the text itself. */
function answerValue(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return raw;
  }
}

/**
 * A run's tool call as the run page shows it (spec 155): one line, its number, its result in words
 * and its time. It opens in place to the tool id, "Asked with" (the arguments) and "Answer" (the
 * raw result), both formatted JSON. A call without a summary reads "Running...". When the runtime
 * kept no raw result the body says only the summary is kept.
 */
export function RunToolLine({
  n,
  call,
  open,
  children,
  className,
}: {
  n: number;
  call: RunToolCall;
  /** Opens the line at first render. */
  open?: boolean;
  /** Extra lines in the body, for example the outside-source label. */
  children?: ReactNode;
  className?: string;
}) {
  const timeFormat = useTimeFormat();
  const running = call.summary === null;
  return (
    <details
      data-slot="run-call"
      data-state={running ? "running" : "done"}
      open={open}
      className={cn("group rounded-md border border-border bg-bg-sunken", className)}
    >
      <summary className="flex min-w-0 cursor-pointer list-none items-center gap-2 px-2.5 py-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        <span className="w-5 flex-none text-fg-muted tabular-nums">{n}</span>
        <StatusBadge family="Step" state={running ? "running" : "succeeded"} />
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
          {running ? "Running..." : call.summary}
        </span>
        <time dateTime={call.at} className="mono flex-none text-fg-muted tabular-nums">
          {formatClock(call.at, timeFormat)}
        </time>
        <ChevronRight
          aria-hidden="true"
          className="size-3.5 flex-none transition-transform group-open:rotate-90"
        />
      </summary>
      <div
        data-slot="run-call-body"
        className="flex flex-col gap-2 border-t border-border px-2.5 py-2 text-sm"
      >
        <p className="m-0 flex flex-wrap gap-x-3">
          <span className="text-fg-muted">Tool</span>
          <span className="mono font-medium">{call.name}</span>
        </p>
        <p className="m-0 text-fg-muted">Asked with</p>
        <JsonBlock value={call.arguments} label="Asked with" />
        {call.raw ? (
          <>
            <p className="m-0 text-fg-muted">Answer</p>
            <JsonBlock value={answerValue(call.raw)} label="Answer" />
          </>
        ) : (
          <p className="m-0 text-fg-muted">The runtime keeps only the summary of the answer.</p>
        )}
        {children}
      </div>
    </details>
  );
}
