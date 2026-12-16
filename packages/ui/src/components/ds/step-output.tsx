import type { HostCommandRunView } from "@infra-plane/contracts";
import { useState } from "react";
import { formatJson } from "../../lib/format-json";
import type { LogLine } from "./log-stream";

/** Lines of a step's log shown before "Show all N lines". */
export const OUTPUT_TAIL_LINES = 10;

const preClass =
  "mono m-0 max-h-80 overflow-auto rounded-md border border-border bg-bg-sunken p-2 text-sm whitespace-pre-wrap [overflow-wrap:anywhere] outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** Output text as it is shown: JSON is formatted the one way the app formats it; anything else stays as written. */
export function outputText(text: string): string {
  const t = text.trim();
  if (!(t.startsWith("{") || t.startsWith("["))) return text;
  try {
    return formatJson(JSON.parse(t));
  } catch {
    return text;
  }
}

/**
 * One step's output from the task log: the last lines, with the earlier ones behind "Show all N
 * lines". Plain preformatted text; the page streams new lines into `lines` while the step runs.
 */
export function StepLogOutput({ lines, label }: { lines: readonly LogLine[]; label: string }) {
  const [all, setAll] = useState(false);
  if (lines.length === 0) return null;
  const hidden = lines.length - OUTPUT_TAIL_LINES;
  const shown = all || hidden <= 0 ? lines : lines.slice(-OUTPUT_TAIL_LINES);
  return (
    <section data-slot="step-output" aria-label={label} className="flex flex-col gap-1.5">
      <h4 className="m-0 text-xs font-semibold text-fg-muted">Output</h4>
      <pre
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must take focus
        tabIndex={0}
        className={preClass}
      >
        {shown.map((l) => outputText(l.text)).join("\n")}
      </pre>
      {hidden > 0 ? (
        <button
          type="button"
          aria-expanded={all}
          onClick={() => setAll((a) => !a)}
          className="self-start rounded-sm text-sm text-fg-accent underline underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {all ? `Show only the last ${OUTPUT_TAIL_LINES} lines` : `Show all ${lines.length} lines`}
        </button>
      ) : null}
    </section>
  );
}

const exitText = (run: HostCommandRunView): string =>
  run.exitCode === null
    ? run.error
      ? `no result: ${run.error}`
      : "no result"
    : `exit code ${run.exitCode}`;

/** One labelled stream of a host command; an empty stream says so. */
function Stream({ name, text }: { name: string; text: string }) {
  return (
    <div data-slot="host-stream" data-stream={name} className="flex flex-col gap-1">
      <h5 className="m-0 text-xs font-semibold text-fg-muted">
        {name === "stdout" ? "Standard output (stdout)" : "Standard error (stderr)"}
      </h5>
      {text === "" ? (
        <p className="m-0 text-sm text-fg-muted">Nothing was written.</p>
      ) : (
        <pre
          // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must take focus
          tabIndex={0}
          className={preClass}
        >
          {outputText(text)}
        </pre>
      )}
    </div>
  );
}

/**
 * What a runbook host command wrote: stdout and stderr each labelled, with the exit code. Operator-only
 * and already redacted when stored (ADR-0075 decision 7); the plan itself never holds it.
 */
export function HostCommandOutput({ run }: { run: HostCommandRunView }) {
  return (
    <section data-slot="host-output" aria-label="Command output" className="flex flex-col gap-2">
      <h4 className="m-0 flex flex-wrap items-baseline gap-x-2 text-xs font-semibold text-fg-muted">
        Output
        <span data-slot="exit-code" className="mono font-normal text-fg">
          {exitText(run)}
        </span>
        {run.durationMs === null ? null : (
          <span className="font-normal">{(run.durationMs / 1000).toFixed(1)} s</span>
        )}
      </h4>
      {run.errorMessage ? <p className="m-0 text-sm">{run.errorMessage}</p> : null}
      <Stream name="stdout" text={run.stdout} />
      <Stream name="stderr" text={run.stderr} />
      {run.truncated ? (
        <p className="m-0 text-sm text-fg-muted">The output was cut at its size limit.</p>
      ) : null}
    </section>
  );
}
