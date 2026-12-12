// Turns one output line of a runner into a runner event kind (spec 058, R4). A line no rule knows is
// a plain `line`. The exit code decides the outcome, not these kinds (see runner.ts).
import type { RunnerEvent } from "@infra-plane/core";

export interface Classified {
  readonly kind: RunnerEvent["kind"];
  readonly text: string;
}
export type Classifier = (line: string) => Classified;

const KINDS = new Set(["task-start", "ok", "changed", "failed", "skipped", "line"]);

/** A line that is a JSON object `{kind, text}` with a known kind is already an event. */
const structured = (line: string): Classified | null => {
  if (!line.startsWith("{")) return null;
  try {
    const v = JSON.parse(line) as { kind?: unknown; text?: unknown };
    if (typeof v.kind === "string" && KINDS.has(v.kind) && typeof v.text === "string") {
      return { kind: v.kind as Classified["kind"], text: v.text };
    }
  } catch {
    // not JSON: a plain line
  }
  return null;
};

const ANSIBLE_EVENTS: Readonly<Record<string, Classified["kind"]>> = {
  playbook_on_task_start: "task-start",
  runner_on_ok: "ok",
  runner_on_failed: "failed",
  runner_on_unreachable: "failed",
  runner_item_on_failed: "failed",
  runner_on_skipped: "skipped",
};

/** An ansible-runner style JSON event: `{event, event_data: {task}, stdout}`. */
const ansibleJson = (line: string): Classified | null => {
  if (!line.startsWith("{")) return null;
  try {
    const v = JSON.parse(line) as {
      event?: unknown;
      stdout?: unknown;
      event_data?: { task?: unknown; res?: { changed?: unknown } };
    };
    if (typeof v.event !== "string") return null;
    let kind = ANSIBLE_EVENTS[v.event];
    if (!kind) return { kind: "line", text: typeof v.stdout === "string" ? v.stdout : line };
    if (kind === "ok" && v.event_data?.res?.changed === true) kind = "changed";
    const task = typeof v.event_data?.task === "string" ? v.event_data.task : "";
    const out = typeof v.stdout === "string" && v.stdout !== "" ? v.stdout : task;
    return { kind, text: out === "" ? v.event : out };
  } catch {
    return null;
  }
};

export const classifyAnsible: Classifier = (line) =>
  ansibleJson(line) ??
  (/^TASK \[|^PLAY \[|^RUNNING HANDLER \[/.test(line)
    ? { kind: "task-start", text: line }
    : /^changed: /.test(line)
      ? { kind: "changed", text: line }
      : /^ok: /.test(line)
        ? { kind: "ok", text: line }
        : /^(fatal|failed): /.test(line)
          ? { kind: "failed", text: line }
          : /^skipping: /.test(line)
            ? { kind: "skipped", text: line }
            : { kind: "line", text: line });

export const classifyCompose: Classifier = (line) =>
  structured(line) ??
  (/\b(Started|Recreated|Created|Pulled|Removed|Recreate)\s*$/.test(line)
    ? { kind: "changed", text: line }
    : /\b(Running|Healthy|Up to date)\s*$/.test(line)
      ? { kind: "ok", text: line }
      : /\bError\b/.test(line)
        ? { kind: "failed", text: line }
        : { kind: "line", text: line });

export const classifyScript: Classifier = (line) =>
  structured(line) ?? { kind: "line", text: line };
