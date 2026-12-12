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
