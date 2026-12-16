// Executable runbooks in the web app (spec 118): the API calls, the paths, and the small pure
// helpers the pages share.
import {
  type RunbookListView,
  type RunbookRunView,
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
export const runbookPath = (id: string, run?: string): string =>
  `/agents/runbooks/${encodeURIComponent(id)}${run ? `?run=${encodeURIComponent(run)}` : ""}`;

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

/** What a Runbooks row says about running from here, in words (spec 151). */
export function runbookRunnableText(r: { runnableSteps: number; invalidSteps: number }): string {
  const cannot = `${r.invalidSteps} ${r.invalidSteps === 1 ? "step cannot" : "steps cannot"} run`;
  if (r.runnableSteps === 0) {
    return r.invalidSteps > 0 ? cannot : "Read only, no steps run from here";
  }
  return r.invalidSteps > 0 ? `Can be run from here, ${cannot}` : "Can be run from here";
}
