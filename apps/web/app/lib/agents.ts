// Pure helpers of the Automation pages (spec 052): the run's events folded into what the run page
// shows, and the task text "Check this VM" sends. Kept out of the route modules so loaders and
// tests can import them.
import type { RunEventView, RunState, RunView } from "@infra-plane/contracts";
import { isRunFinal } from "@infra-plane/contracts";
import type { RunToolCall } from "@infra-plane/ui/components/ds/run-tool-row";

export { isRunFinal };

/** One line of the run page's timeline, in event order. */
export type RunTimelineItem =
  | { kind: "tool"; seq: number; call: RunToolCall }
  | { kind: "message"; seq: number; at: string; text: string }
  | { kind: "status"; seq: number; at: string; state: RunState }
  | { kind: "plan"; seq: number; at: string; planId: string }
  | { kind: "error"; seq: number; at: string; message: string };

/**
 * Folds `tool.started` and `tool.completed` into one row per call: a completion fills the oldest
 * open call of the same name, and a completion with no start (the start was dropped from the
 * bounded event list) is a row of its own.
 */
export function runTimeline(events: readonly RunEventView[]): RunTimelineItem[] {
  const items: RunTimelineItem[] = [];
  const open = new Map<string, Extract<RunTimelineItem, { kind: "tool" }>[]>();
  for (const e of events) {
    switch (e.type) {
      case "tool.started": {
        const item: Extract<RunTimelineItem, { kind: "tool" }> = {
          kind: "tool",
          seq: e.seq,
          call: { name: e.name, arguments: e.arguments, summary: null, at: e.at },
        };
        items.push(item);
        open.set(e.name, [...(open.get(e.name) ?? []), item]);
        break;
      }
      case "tool.completed": {
        const pending = open.get(e.name)?.shift();
        if (pending) {
          pending.call.summary = e.summary;
        } else {
          items.push({
            kind: "tool",
            seq: e.seq,
            call: { name: e.name, arguments: e.arguments, summary: e.summary, at: e.at },
          });
        }
        break;
      }
      case "message":
        items.push({ kind: "message", seq: e.seq, at: e.at, text: e.text });
        break;
      case "status":
        items.push({ kind: "status", seq: e.seq, at: e.at, state: e.state });
        break;
      case "plan.proposed":
        items.push({ kind: "plan", seq: e.seq, at: e.at, planId: e.planId });
        break;
      case "error":
        items.push({ kind: "error", seq: e.seq, at: e.at, message: e.message });
        break;
    }
  }
  return items;
}

/** What a run in input-required says it waits on. */
export function waitingNotice(run: Pick<RunView, "state" | "waitingOnPlanId">): string | null {
  if (run.state !== "input-required") return null;
  return run.waitingOnPlanId
    ? "This run is paused. It waits on approval of the plan it proposed. Review the plan, and the run goes on once it is decided."
    : "This run is paused and waits for input.";
}

/** The task "Check this VM" starts: read first, propose a plan only when a change is needed. */
export function checkVmTask(vm: { vmid: number; name: string }): string {
  return `Check VM ${vm.name} (vmid ${vm.vmid}). Read its state, its snapshots, its backups and its recent timeline, and report what you find. Propose a plan only if a change is needed.`;
}

export const vmContextId = (vmid: number): string => `vm:${vmid}`;

/** A run's tool calls counted for the Automation page ("3 tool calls"). */
export function toolCallsText(n: number): string {
  return `${n} tool ${n === 1 ? "call" : "calls"}`;
}

/** Inbox kinds an investigation can start from (spec 053 D3): the alert kinds. */
export const INVESTIGATE_KINDS: readonly string[] = [
  "check.down",
  "check.silent",
  "backup.verification-failed",
  "backup.behind",
];

export const canInvestigate = (kind: string): boolean => INVESTIGATE_KINDS.includes(kind);

/** Where a run's subject links to: an inbox item page, or the entity page for `vm:<vmid>`. */
export function subjectLink(subject: string): { href: string; label: string } | null {
  const i = subject.indexOf(":");
  if (i <= 0) return null;
  const kind = subject.slice(0, i);
  if (canInvestigate(kind))
    return { href: `/inbox/${encodeURIComponent(subject)}`, label: subject };
  if (kind === "vm") {
    return { href: `/estate/vms/${encodeURIComponent(subject.slice(i + 1))}`, label: subject };
  }
  return null;
}

/**
 * Where a Paperclip run's issue is, built from the runtime's base URL and the run's external ref
 * (the issue id; spec 079 D6). Shown as text only, never fetched or linked. The path is the
 * adapter's assumption (`ISSUE_URL_PATH` in packages/agent-runtime-paperclip/src/fields.ts).
 */
export const paperclipIssueUrl = (
  runtime: { kind: string; baseUrl: string | null } | null,
  externalRef: string | null,
): string | null =>
  runtime?.kind === "paperclip" && runtime.baseUrl && externalRef
    ? `${runtime.baseUrl.replace(/\/+$/, "")}/issues/${encodeURIComponent(externalRef)}`
    : null;

/** What the Automation page row and run page call a run's kind. */
export const runKindLabel = (kind: RunView["kind"]): string =>
  kind === "investigation" ? "Investigation" : "Check";

/**
 * Tools whose results carry text from outside infra-plane (spec 053 D6, I6): logs and documents.
 * The run page labels these rows and shows their text as plain text only.
 */
export const UNTRUSTED_TOOLS: readonly string[] = [
  "get_workload_logs",
  "get_task_log",
  "get_document",
  "find_runbook",
  "query_logs",
  "log_patterns",
  "query_logs_native",
];

export const isUntrustedTool = (name: string): boolean => UNTRUSTED_TOOLS.includes(name);

/** The text of the newest agent message, or null when the run has none. */
function latestMessage(run: Pick<RunView, "events">): string | null {
  for (let i = run.events.length - 1; i >= 0; i--) {
    const e = run.events[i];
    if (e?.type === "message" && e.text.trim()) return e.text.trim();
  }
  return null;
}

/** The newest error event's text, or null. */
function latestError(run: Pick<RunView, "events">): string | null {
  for (let i = run.events.length - 1; i >= 0; i--) {
    const e = run.events[i];
    if (e?.type === "error" && e.message.trim()) return e.message.trim();
  }
  return null;
}

/** The brief's one sentence (spec 155): where the run stands, in words, from the run's own fields. */
export function runSentence(
  run: Pick<RunView, "state" | "waitingOnPlanId" | "result" | "events">,
): string {
  switch (run.state) {
    case "input-required": {
      if (!run.waitingOnPlanId) return "The run is paused and waits for input.";
      const said = latestMessage(run);
      return said
        ? `${said} It waits for your approval.`
        : "It proposes a plan and waits for your approval.";
    }
    case "completed":
      return run.result?.trim() || "The run finished.";
    case "failed": {
      const why = latestError(run);
      return why ? `The run failed. ${why}` : "The run failed.";
    }
    case "canceled":
      return "The run was canceled.";
    case "submitted":
      return "The run is submitted and waits for the agent to start.";
    default:
      return "The agent is working.";
  }
}

/** What the run found: its leading hypothesis, else the summary of its latest tool call, else null. */
export function runFound(run: Pick<RunView, "hypotheses" | "events">): string | null {
  const leading = run.hypotheses.find((h) => h.state === "supported");
  if (leading) return leading.statement;
  const items = runTimeline(run.events);
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (it?.kind === "tool" && it.call.summary) return it.call.summary;
  }
  return null;
}

/** "by operator", "by agent", for who started the run. */
export const startedByText = (actor: { kind: string }): string => `by ${actor.kind}`;
