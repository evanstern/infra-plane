// Paperclip adapter for the agent-runtime port (ADR-0072, spec 079 D2). Paperclip models work as
// issues assigned to an agent in a company, so a run is an issue: the ref is the issue id.
// Talks to the Paperclip REST API over an injected fetch; no timers or network of its own.
//
// Polled, not streamed (`stream: false`): every `events` call rebuilds the run's events from the
// issue (status and timestamps) and its comments. `seq` is a pure function of event times, so a
// cursor survives between polls: an event's seq depends only on events before it.
import { createHash } from "node:crypto";
import {
  type AgentEventBatch,
  type AgentRunContext,
  type AgentRunEvent,
  type AgentRunState,
  type AgentRunStatus,
  type AgentRuntimeCapabilities,
  type AgentRuntimePort,
  isAgentRunFinal,
  PortError,
} from "@infra-plane/core";
import {
  asDate,
  CONTEXT_FENCE,
  FIELD,
  ISSUE_URL_PATH,
  isRecord,
  KEY_LABEL,
  listOf,
  PLAN_ID,
  pick,
  pickString,
  STATUS_STATE,
  STATUS_WRITE,
} from "./fields.js";

export interface PaperclipAgentRuntimeOptions {
  /** Base URL of the Paperclip server, e.g. https://paperclip.example.internal (no `/api`). */
  readonly baseUrl: string;
  /** Bearer key, sent as `Authorization: Bearer <key>`. Never logged or put in errors. */
  readonly apiKey: string;
  /** The company issues are created in (its id). */
  readonly company: string;
  /** The project issues are filed under, when set. */
  readonly project?: string | undefined;
  /** The agent issues are assigned to (its id or shortname). */
  readonly agent: string;
  readonly fetch?: typeof fetch;
}

export interface PaperclipAgentRuntime extends AgentRuntimePort {
  /** GET /api/companies/{company}: a cheap read for Settings → Check. */
  probe(): Promise<void>;
}

/** Where an issue is shown, as text only (spec 079 D6). */
export const paperclipIssueUrl = (baseUrl: string, ref: string): string =>
  `${baseUrl.replace(/\/+$/, "")}${ISSUE_URL_PATH}${encodeURIComponent(ref)}`;

export const mapStatus = (status: string | null): AgentRunState =>
  (status ? STATUS_STATE[status] : undefined) ?? "working";

const codeFor = (http: number): PortError["code"] => {
  if (http === 401 || http === 403) return "Forbidden";
  if (http === 404) return "NotFound";
  if (http === 409 || http === 422) return "Conflict";
  if (http === 408 || http === 425 || http === 429 || http >= 500) return "Unreachable";
  return "Invalid";
};

const TITLE_MAX = 120;

const titleOf = (task: string): string => {
  const first = (task.split("\n").find((l) => l.trim() !== "") ?? task).trim();
  return first.length > TITLE_MAX ? `${first.slice(0, TITLE_MAX - 1)}…` : first || "Agent task";
};

const keyLabel = (key: string): string =>
  createHash("sha256").update(key).digest("hex").slice(0, 32);

interface IssueView {
  readonly id: string;
  readonly rawStatus: string | null;
  readonly state: AgentRunState;
  readonly raw: Record<string, unknown>;
}

type NewEvent = AgentRunEvent extends infer E
  ? E extends unknown
    ? Omit<E, "seq" | "at">
    : never
  : never;

interface Timed {
  readonly at: Date;
  readonly rank: number;
  readonly ord: number;
  readonly event: NewEvent;
}

export const createPaperclipAgentRuntime = (
  opts: PaperclipAgentRuntimeOptions,
): PaperclipAgentRuntime => {
  const doFetch = opts.fetch ?? fetch;
  const base = opts.baseUrl.replace(/\/+$/, "");
  const company = encodeURIComponent(opts.company);

  const call = async (
    method: "GET" | "POST" | "PATCH",
    path: string,
    body?: unknown,
  ): Promise<unknown> => {
    const headers: Record<string, string> = {
      accept: "application/json",
      authorization: `Bearer ${opts.apiKey}`,
    };
    if (body !== undefined) headers["content-type"] = "application/json";
    let res: Response;
    try {
      res = await doFetch(`${base}${path}`, {
        method,
        headers,
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
    } catch (cause) {
      throw new PortError("Unreachable", "the agent runtime could not be reached", { cause });
    }
    if (!res.ok) {
      await res.body?.cancel().catch(() => undefined);
      throw new PortError(codeFor(res.status), `the agent runtime answered ${res.status}`);
    }
    try {
      return (await res.json()) as unknown;
    } catch {
      return {};
    }
  };

  const issuePath = (ref: string): string => `/api/issues/${encodeURIComponent(ref)}`;

  const view = (data: unknown, fallbackId: string): IssueView => {
    const raw = isRecord(data) ? data : {};
    const rawStatus = pickString(raw, FIELD.status);
    return {
      id: pickString(raw, FIELD.id) ?? fallbackId,
      rawStatus,
      state: mapStatus(rawStatus),
      raw,
    };
  };

  const getIssue = async (ref: string): Promise<IssueView> => {
    if (ref.trim() === "") throw new PortError("NotFound", "no such run");
    return view(await call("GET", issuePath(ref)), ref);
  };

  const comments = async (ref: string): Promise<Record<string, unknown>[]> =>
    listOf(await call("GET", `${issuePath(ref)}/comments`)).filter((c) => {
      // A comment a person wrote (not an agent) is not the agent's message.
      const byAgent = pick(c, FIELD.commentAgent) !== undefined;
      const byUser = pick(c, FIELD.commentUser) !== undefined;
      return byAgent || !byUser;
    });

  const commentText = (c: Record<string, unknown>): string =>
    pickString(c, FIELD.commentBody) ?? "";

  const statusOf = async (v: IssueView): Promise<AgentRunStatus> => {
    // The final message is the agent's last comment once the issue is done or waiting.
    const wantsResult = v.state === "completed" || v.state === "input-required";
    let result: string | null = null;
    if (wantsResult) {
      const last = (await comments(v.id)).filter((c) => commentText(c) !== "").at(-1);
      result = last ? commentText(last) : null;
    }
    return { ref: v.id, state: v.state, result };
  };

  const probe = async (): Promise<void> => {
    await call("GET", `/api/companies/${company}`);
  };

  const capabilities: AgentRuntimeCapabilities = { stream: false, cancel: true, resume: true };

  const timeline = (v: IssueView, cs: Record<string, unknown>[]): Timed[] => {
    const created = asDate(pick(v.raw, FIELD.createdAt)) ?? new Date(0);
    const updated = asDate(pick(v.raw, FIELD.updatedAt)) ?? created;
    const started = asDate(pick(v.raw, FIELD.startedAt));
    const out: Timed[] = [
      { at: created, rank: 0, ord: 0, event: { type: "status", state: "submitted" } },
    ];
    if (started) {
      out.push({ at: started, rank: 1, ord: 0, event: { type: "status", state: "working" } });
    } else if (v.state === "working") {
      out.push({ at: updated, rank: 1, ord: 0, event: { type: "status", state: "working" } });
    }
    for (const [i, c] of cs.entries()) {
      const text = commentText(c);
      if (text === "") continue;
      const at = asDate(pick(c, FIELD.commentCreatedAt)) ?? created;
      out.push({ at, rank: 2, ord: i * 2, event: { type: "message", text } });
      const plan = PLAN_ID.exec(text);
      if (plan) {
        out.push({
          at,
          rank: 2,
          ord: i * 2 + 1,
          event: { type: "plan.proposed", planId: plan[0] },
        });
      }
    }
    if (v.state === "completed") {
      const at = asDate(pick(v.raw, FIELD.completedAt)) ?? updated;
      out.push({ at, rank: 3, ord: 0, event: { type: "status", state: "completed" } });
    } else if (v.state === "canceled") {
      const at = asDate(pick(v.raw, FIELD.cancelledAt)) ?? updated;
      out.push({ at, rank: 3, ord: 0, event: { type: "status", state: "canceled" } });
    } else if (v.state === "input-required") {
      out.push({
        at: updated,
        rank: 3,
        ord: 0,
        event: { type: "status", state: "input-required" },
      });
    }
    if (v.rawStatus !== null && STATUS_STATE[v.rawStatus] === undefined) {
      // A status this adapter does not know reads as working; the raw value is shown.
      out.push({
        at: updated,
        rank: 3,
        ord: 1,
        event: { type: "message", text: `Paperclip status: ${v.rawStatus}` },
      });
    }
    return out;
  };

  return {
    kind: "paperclip",
    capabilities: () => capabilities,
    probe,

    async submit(task: string, context: AgentRunContext, idempotencyKey: string) {
      const label = keyLabel(idempotencyKey);
      // A replay finds the issue the first call made.
      const found = listOf(
        await call(
          "GET",
          `/api/companies/${company}/issues?kvLabel=${encodeURIComponent(`${KEY_LABEL}=${label}`)}`,
        ),
      );
      const known = found.map((i) => pickString(i, FIELD.id)).find((id) => id !== null);
      if (known) return statusOf(await getIssue(known));

      let description = task;
      if (context.contextIds.length > 0) {
        description += `\n\n\`\`\`${CONTEXT_FENCE}\n${JSON.stringify({ contextIds: context.contextIds })}\n\`\`\``;
      }
      const created = view(
        await call("POST", `/api/companies/${company}/issues`, {
          title: titleOf(task),
          description,
          status: STATUS_WRITE.create,
          assigneeAgentId: opts.agent,
          ...(opts.project ? { projectId: opts.project } : {}),
          kvLabels: { [KEY_LABEL]: label },
        }),
        "",
      );
      if (created.id === "")
        throw new PortError("Invalid", "the agent runtime did not return an issue id");
      return { ref: created.id, state: created.state, result: null };
    },

    async get(ref) {
      return statusOf(await getIssue(ref));
    },

    async events(ref, after = 0): Promise<AgentEventBatch> {
      const v = await getIssue(ref);
      const cs = await comments(ref);
      const items = timeline(v, cs).sort(
        (a, b) => a.at.getTime() - b.at.getTime() || a.rank - b.rank || a.ord - b.ord,
      );
      const origin = items[0]?.at.getTime() ?? 0;
      const all: AgentRunEvent[] = [];
      let prev = 0;
      for (const it of items) {
        const seq = Math.max(prev + 1, Math.max(0, it.at.getTime() - origin) * 100);
        prev = seq;
        all.push({ ...it.event, seq, at: it.at } as AgentRunEvent);
      }
      const cursor = all.reduce((m, e) => Math.max(m, e.seq), after);
      return { events: all.filter((e) => e.seq > after), cursor };
    },

    async cancel(ref) {
      const now = await getIssue(ref);
      if (isAgentRunFinal(now.state)) return statusOf(now);
      await call("PATCH", issuePath(ref), { status: STATUS_WRITE.cancel });
      return statusOf(await getIssue(ref));
    },

    async resume(ref, message) {
      const now = await getIssue(ref);
      if (now.state !== "input-required") {
        throw new PortError("Conflict", "the run is not waiting for input");
      }
      // One call: the comment and the move back to in progress.
      await call("PATCH", issuePath(ref), { status: STATUS_WRITE.resume, comment: message });
      return statusOf(await getIssue(ref));
    },
  };
};
