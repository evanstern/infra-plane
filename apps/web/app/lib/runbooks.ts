// Executable runbooks in the web app (spec 118): the API calls, the paths, and the small pure
// helpers the pages share.
import {
  type PlanDetailView,
  type RunbookCellView,
  type RunbookCommandFingerprint,
  type RunbookListView,
  type RunbookRunView,
  type RunbookStepPreview,
  type RunbookStepRequest,
  type RunbookStepView,
  type RunbookView,
  runbookListSchema,
  runbookRunSchema,
  runbookRunsSchema,
  runbookStepResultSchema,
  runbookViewSchema,
} from "@infra-plane/contracts";
import { request } from "~/lib/api";

export type { RunbookListView, RunbookRunView, RunbookStepView, RunbookView };

/** The runbook page; `run` selects one run of it. */
export const runbookPath = (id: string, run?: string, approveOnce = false): string =>
  `/agents/runbooks/${encodeURIComponent(id)}${
    run ? `?run=${encodeURIComponent(run)}${approveOnce ? "&approve=once" : ""}` : ""
  }`;

const jsonPost = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

export const getRunbooks = (): Promise<RunbookListView> =>
  request("/api/runbooks", null, runbookListSchema);

export const getRunbook = (id: string): Promise<RunbookView> =>
  request(`/api/runbooks/get?id=${encodeURIComponent(id)}`, null, runbookViewSchema);

export async function getRunbookRuns(runbookId: string): Promise<RunbookRunView[]> {
  const body = await request(
    `/api/runbooks/runs?runbookId=${encodeURIComponent(runbookId)}&limit=20`,
    null,
    runbookRunsSchema,
  );
  return body.runs;
}

export const getRunbookRun = (runId: string): Promise<RunbookRunView> =>
  request(`/api/runbooks/runs/${encodeURIComponent(runId)}`, null, runbookRunSchema);

export const startRunbookRun = (
  body: { runbookId: string; params?: Record<string, string> },
  csrf: string | null,
): Promise<RunbookRunView> => request("/api/runbooks/runs", csrf, runbookRunSchema, jsonPost(body));

export const stepRunbookRun = (runId: string, body: RunbookStepRequest, csrf: string | null) =>
  request(
    `/api/runbooks/runs/${encodeURIComponent(runId)}/step`,
    csrf,
    runbookStepResultSchema,
    jsonPost(body),
  );

/** ADR-0131: records the one approval of the run's commands, echoing what was shown. */
export const approveRunbookRun = (
  runId: string,
  fingerprints: RunbookCommandFingerprint[],
  csrf: string | null,
): Promise<RunbookRunView> =>
  request(
    `/api/runbooks/runs/${encodeURIComponent(runId)}/approval`,
    csrf,
    runbookRunSchema,
    jsonPost({ fingerprints }),
  );

export const skipRunbookStep = (
  runId: string,
  body: { step: number; reason: string },
  csrf: string | null,
): Promise<RunbookRunView> =>
  request(
    `/api/runbooks/runs/${encodeURIComponent(runId)}/skip`,
    csrf,
    runbookRunSchema,
    jsonPost(body),
  );

/** The step pill's state: a step waiting on its plan reads as pending, with a line saying so. */
export const pillStateOf = (s: RunbookStepView): string =>
  s.state === "waiting-plan" ? "pending" : s.state;

/** "2 of 4 steps done", counting skipped steps as done. */
export function progressText(run: RunbookRunView): string {
  const done = run.steps.filter((s) => s.state === "succeeded" || s.state === "skipped").length;
  return `${done} of ${run.steps.length} steps done`;
}

/** The newest run that is still open, or null. */
export const openRunOf = (runs: readonly RunbookRunView[]): RunbookRunView | null =>
  runs.find((r) => r.state === "open") ?? null;

export const planPathOf = (planId: string): string => `/plans/${encodeURIComponent(planId)}`;

/** A prose block split into headings, bullet lists and paragraphs, for the page's plain render. */
export type ProseBlock =
  | { kind: "heading"; level: 1 | 2 | 3; text: string }
  | { kind: "list"; items: string[] }
  | { kind: "paragraph"; text: string };

export function proseBlocks(text: string): ProseBlock[] {
  const out: ProseBlock[] = [];
  let para: string[] = [];
  let list: string[] = [];
  const flush = () => {
    if (para.length > 0) out.push({ kind: "paragraph", text: para.join(" ") });
    if (list.length > 0) out.push({ kind: "list", items: list });
    para = [];
    list = [];
  };
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    const h = /^(#{1,3})\s+(.*)$/.exec(line);
    const li = /^[-*]\s+(.*)$/.exec(line);
    if (line === "") flush();
    else if (h) {
      flush();
      out.push({
        kind: "heading",
        level: (h[1] as string).length as 1 | 2 | 3,
        text: h[2] as string,
      });
    } else if (li) {
      if (para.length > 0) flush();
      list.push(li[1] as string);
    } else {
      if (list.length > 0) flush();
      para.push(line);
    }
  }
  flush();
  return out;
}

// The page's plain-words helpers (spec 152) ------------------------------------------------------------

/** A cell or step that writes: a host command, or a tool that records or proposes a change. */
export const isWriteCell = (c: {
  kind: "tool" | "command";
  effect: "read" | "ui" | "record" | "change" | null;
}): boolean => c.kind === "command" || c.effect === "record" || c.effect === "change";

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** The brief's counts, from the runbook's cells. */
export function stepCounts(cells: readonly RunbookCellView[]) {
  const invalid = cells.filter((c) => !c.valid).length;
  const valid = cells.filter((c) => c.valid);
  const commands = valid.filter((c) => c.kind === "command").length;
  const changes = valid.filter((c) => c.kind !== "command" && isWriteCell(c)).length;
  const reads = valid.length - commands - changes;
  return { total: cells.length, reads, commands, changes, invalid };
}

/** "3 steps: 1 read, 1 run a command · 1 step cannot run". */
export function briefLine(cells: readonly RunbookCellView[]): string {
  const c = stepCounts(cells);
  const parts = [
    c.reads > 0 ? `${c.reads} read` : "",
    c.commands > 0 ? `${c.commands} run a command` : "",
    c.changes > 0 ? `${c.changes} change something` : "",
  ].filter((p) => p !== "");
  const head = `${plural(c.total, "step", "steps")}${parts.length > 0 ? `: ${parts.join(", ")}` : ""}`;
  return c.invalid > 0 ? `${head} · ${plural(c.invalid, "step", "steps")} cannot run` : head;
}

/** What starting does: reads run on their own, and the run stops at each write for approval. */
export function startSentence(cells: readonly RunbookCellView[]): string {
  const c = stepCounts(cells);
  const stops = c.commands + c.changes;
  const reads = c.reads === 1 ? "reads once" : `reads ${c.reads} times`;
  const what =
    c.changes === 0
      ? plural(stops, "command", "commands")
      : plural(stops, "step that changes something", "steps that change something");
  if (c.reads > 0 && stops > 0) {
    return `This run ${reads} on its own and stops at ${what} for your approval.`;
  }
  if (stops > 0) return `This run stops at ${what} for your approval.`;
  return `This run ${reads} on its own.`;
}

/** The step a run waits on: the next to run, else one that waits for its plan; null when none. */
export function waitingIndex(run: RunbookRunView): number | null {
  if (run.state !== "open") return null;
  if (run.nextStep !== null) return run.nextStep;
  const waiting = run.steps.find((s) => s.state === "waiting-plan");
  return waiting ? waiting.index : null;
}

/** One line for the Earlier runs tab. */
export function runLine(run: RunbookRunView): string {
  if (run.state === "open") {
    const at = waitingIndex(run);
    return at === null ? "open" : `open, step ${at + 1} waits`;
  }
  const skipped = run.steps.filter((s) => s.state === "skipped" && !s.invalid);
  const done = run.steps.filter((s) => s.state === "succeeded").length + skipped.length;
  const named = skipped.map(
    (s) => `step ${s.index + 1} skipped${s.skipReason ? `: ${s.skipReason}` : ""}`,
  );
  return [`finished, ${done} of ${run.steps.length} steps`, ...named].join(", ");
}

/** A step's time, "0.8 s" or "6.4 s"; null when it has none. */
export function stepSeconds(ms: number | null): string | null {
  return ms === null ? null : `${(ms / 1000).toFixed(1)} s`;
}

/** A result as indented JSON when it parses, else as written. */
export function prettyOutput(raw: string): string {
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
}

/**
 * Reads run on their own: when the run's next step only reads, ask the step API to run on to the
 * next write (`toNextWrite`). A step that writes, or a failed read, is left for the operator.
 */
export async function runReadsOn(
  run: RunbookRunView,
  csrf: string | null,
): Promise<RunbookRunView> {
  const next = run.state === "open" && run.nextStep !== null ? run.steps[run.nextStep] : undefined;
  if (next?.state !== "pending" || next.kind === "command") return run;
  if (next.effect === "record" || next.effect === "change") return run;
  return (await stepRunbookRun(run.id, { toNextWrite: true }, csrf)).run;
}

/** Start a run, then run its leading reads on their own. A failure of the reads leaves the run started. */
export async function startRunWithReads(
  body: { runbookId: string; params?: Record<string, string> },
  csrf: string | null,
): Promise<RunbookRunView> {
  const started = await startRunbookRun(body, csrf);
  return runReadsOn(started, csrf).catch(() => started);
}

/** What a Runbooks row says about running from here, in words (spec 151). */
export function runbookRunnableText(r: { runnableSteps: number; invalidSteps: number }): string {
  const cannot = `${r.invalidSteps} ${r.invalidSteps === 1 ? "step cannot" : "steps cannot"} run`;
  if (r.runnableSteps === 0) {
    return r.invalidSteps > 0 ? cannot : "Read only, no steps run from here";
  }
  return r.invalidSteps > 0 ? `Can be run from here, ${cannot}` : "Can be run from here";
}

// Spec 153, ADR-0132: the plan a step shows, and the check that the plan the gate made is the one shown.

const sameValue = (a: unknown, b: unknown): boolean => {
  if (a !== null && b !== null && typeof a === "object" && typeof b === "object") {
    return JSON.stringify(a) === JSON.stringify(b);
  }
  return String(a) === String(b);
};

/**
 * True when the proposed plan is the one the preview showed (ADR-0132 decision 2). A command: the
 * same resolved text, timeout, host and account. A tool cell: the same action, target and every
 * parameter the cell set. Anything that cannot be compared is not a match, so the press stops.
 */
export function planMatchesPreview(
  preview: RunbookStepPreview,
  step: RunbookStepView,
  plan: PlanDetailView,
): boolean {
  if (preview.command) {
    const target = plan.target as { kind?: string; entity?: string; account?: string };
    return (
      plan.action === "host.command" &&
      target.kind === "host-command" &&
      plan.params.command === preview.command.text &&
      Number(plan.params.timeoutSec) === preview.command.timeoutSec &&
      target.entity === preview.command.host &&
      preview.command.account !== null &&
      target.account === preview.command.account
    );
  }
  const input = step.input ?? {};
  if (typeof input.action !== "string" || plan.action !== input.action) return false;
  for (const [key, expected] of Object.entries(input)) {
    if (key === "action") continue;
    if (key === "params") {
      if (expected === null || typeof expected !== "object") return false;
      for (const [k, v] of Object.entries(expected as Record<string, unknown>)) {
        if (!(k in plan.params) || !sameValue(plan.params[k], v)) return false;
      }
    } else if (key === "vmid") {
      if (!sameValue(plan.vmid, expected)) return false;
    } else if (!(key in plan.params) || !sameValue(plan.params[key], expected)) {
      return false;
    }
  }
  return true;
}

/** What the step's plan changes, in words: a command that is not declared read-only runs on the host. */
export const planChangeWords = (preview: RunbookStepPreview): string =>
  preview.command
    ? "Runs a command on the host"
    : preview.effect === "record"
      ? "Writes a record"
      : "Proposes a plan; nothing changes until it is approved and applied";

// Spec 154, ADR-0131: one approval for a run's commands ------------------------------------------------

/** How many valid command cells a runbook has; two or more offer the choice at the start. */
export const commandCount = (cells: readonly RunbookCellView[]): number =>
  cells.filter((c) => c.kind === "command" && c.valid).length;

/** "Show me both commands now and approve once", or "the N commands" for more than two. */
export const approveOnceLabel = (n: number): string =>
  `Show me ${n === 2 ? "both" : `the ${n}`} commands now and approve once`;

/** The commands of an open run still to run, as the run shows them (host, account, text, hash). */
export const commandsToApprove = (run: RunbookRunView): RunbookStepView[] =>
  run.state === "open" ? run.steps.filter((s) => s.command !== null) : [];

/** What the approval echoes back: each command as it was shown; null when one cannot be shown whole. */
export function fingerprintsOf(
  steps: readonly RunbookStepView[],
): RunbookCommandFingerprint[] | null {
  const out: RunbookCommandFingerprint[] = [];
  for (const s of steps) {
    const c = s.command;
    if (!c || c.account === null || c.commandSha256 === null) return null;
    out.push({ step: s.index, commandSha256: c.commandSha256, host: c.host, account: c.account });
  }
  return out.length > 0 ? out : null;
}

/** True when the run's approval is live and lists the step. */
export const isCoveredStep = (run: RunbookRunView | null, index: number): boolean =>
  run?.state === "open" &&
  run.approval?.state === "live" &&
  run.approval.covers.some((c) => c.step === index);

/** The operator's press: run the commands the approval covers, and the reads between them. */
export const runApproved = (runId: string, csrf: string | null) =>
  stepRunbookRun(runId, { toNextWrite: true, useRunApproval: true }, csrf);
