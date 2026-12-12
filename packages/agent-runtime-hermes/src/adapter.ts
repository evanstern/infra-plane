// Hermes Agent adapter for the agent-runtime port (ADR-0008, spec 052 D2/D3). Talks to the Hermes
// API server over an injected fetch; no timers or network of its own beyond that.
//
// Ref: the chain of Hermes run ids behind one infra-plane run, "<id>" or "<id>~<id>~...", each id
// percent-encoded. Stateless: `resume` continues a finished run as a new Hermes run (in the same
// session, spec 060 D4) and returns the extended ref (the core stores it); event seq is derived
// from the Hermes payload seq and the run's place in the chain, so a cursor survives.
//
// SSE to polls: every `events` call re-reads each run's /events stream from its start, bounded by
// a read window (readWindowMs), a byte cap, and the stream's own end; only whole frames count.
// Events are a pure function of the frames (see events.ts), so seq is stable across polls.
import { createHash } from "node:crypto";
import {
  type AgentEventBatch,
  type AgentRunContext,
  type AgentRunState,
  type AgentRunStatus,
  type AgentRuntimeCapabilities,
  type AgentRuntimePort,
  isAgentRunFinal,
  PortError,
} from "@infra-plane/core";
import { createEventBuilder } from "./events.js";
import { FIELD, isRecord, pickString, STATUS_STATE } from "./fields.js";
import { createSseParser, type SseFrame } from "./sse.js";

export interface HermesAgentRuntimeOptions {
  /** Base URL of the Hermes API server, e.g. https://hermes.example.internal */
  readonly baseUrl: string;
  /** Bearer key; sent as `Authorization: Bearer <key>` when present. Never logged or put in errors. */
  readonly apiKey?: string | undefined;
  readonly fetch?: typeof fetch;
  readonly clock?: () => Date;
  /** Longest one events() call waits on a stream that stays open. Default 1500 ms. */
  readonly readWindowMs?: number;
  /** Bytes read from one stream per poll, at most. Default 4 MiB. */
  readonly maxStreamBytes?: number;
}

export interface HermesAgentRuntime extends AgentRuntimePort {
  /** GET /v1/capabilities, as the server reports it (feature flags, unvalidated). */
  probe(): Promise<Record<string, unknown>>;
}

const SEP = "~";
const enc = (id: string): string => encodeURIComponent(id).replace(/~/g, "%7E");

export const encodeRef = (runIds: readonly string[]): string => runIds.map(enc).join(SEP);

export const decodeRef = (ref: string): string[] => {
  const ids = ref.split(SEP).map((p) => {
    try {
      return decodeURIComponent(p);
    } catch {
      return "";
    }
  });
  if (ids.length === 0 || ids.some((i) => i === "")) {
    throw new PortError("NotFound", "no such run");
  }
  return ids;
};

export const mapStatus = (status: string | null): AgentRunState =>
  (status ? STATUS_STATE[status] : undefined) ?? "working";

const codeFor = (http: number): PortError["code"] => {
  if (http === 401 || http === 403) return "Forbidden";
  if (http === 404) return "NotFound";
  if (http === 409) return "Conflict";
  if (http === 408 || http === 425 || http === 429 || http >= 500) return "Unreachable";
  return "Invalid";
};

interface RunView {
  readonly runId: string;
  readonly rawStatus: string | null;
  readonly state: AgentRunState;
  readonly output: string | null;
  readonly sessionId: string | null;
}

export const createHermesAgentRuntime = (opts: HermesAgentRuntimeOptions): HermesAgentRuntime => {
  const doFetch = opts.fetch ?? fetch;
  const clock = opts.clock ?? (() => new Date());
  const base = opts.baseUrl.replace(/\/+$/, "");
  const windowMs = opts.readWindowMs ?? 1500;
  const maxBytes = opts.maxStreamBytes ?? 4 * 1024 * 1024;

  const call = async (
    method: "GET" | "POST",
    path: string,
    init: { body?: unknown; headers?: Record<string, string>; accept?: string } = {},
  ): Promise<Response> => {
    const headers: Record<string, string> = { accept: init.accept ?? "application/json" };
    if (opts.apiKey) headers.authorization = `Bearer ${opts.apiKey}`;
    if (init.body !== undefined) headers["content-type"] = "application/json";
    Object.assign(headers, init.headers);
    let res: Response;
    try {
      res = await doFetch(`${base}${path}`, {
        method,
        headers,
        ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
      });
    } catch (cause) {
      throw new PortError("Unreachable", "the agent runtime could not be reached", { cause });
    }
    if (!res.ok) {
      await res.body?.cancel().catch(() => undefined);
      throw new PortError(codeFor(res.status), `the agent runtime answered ${res.status}`);
    }
    return res;
  };

  const json = async (res: Response): Promise<Record<string, unknown>> => {
    try {
      const v: unknown = await res.json();
      return isRecord(v) ? v : {};
    } catch {
      return {};
    }
  };

  const view = (data: Record<string, unknown>, fallbackId: string): RunView => {
    const rawStatus = pickString(data, FIELD.status);
    const out = data.output;
    return {
      runId: pickString(data, FIELD.runId) ?? fallbackId,
      rawStatus,
      state: mapStatus(rawStatus),
      output: typeof out === "string" && out !== "" ? out : null,
      sessionId: pickString(data, FIELD.sessionId),
    };
  };

  const getRun = async (runId: string): Promise<RunView> =>
    view(await json(await call("GET", `/v1/runs/${encodeURIComponent(runId)}`)), runId);

  const statusOf = (ref: string, v: RunView): AgentRunStatus => ({
    ref,
    state: v.state,
    result: v.state === "working" ? null : v.output,
  });

  const tail = (ref: string): { ids: string[]; id: string } => {
    const ids = decodeRef(ref);
    return { ids, id: ids[ids.length - 1] as string };
  };

  const startRun = async (
    body: Record<string, unknown>,
    key: string,
  ): Promise<{ id: string; replayed: boolean }> => {
    const res = await call("POST", "/v1/runs", { body, headers: { "idempotency-key": key } });
    const data = await json(res);
    const id = pickString(data, FIELD.runId);
    if (!id) throw new PortError("Invalid", "the agent runtime did not return a run id");
    return { id, replayed: res.headers.get("idempotency-replayed") === "true" };
  };

  /** Reads one run's stream to its end, the window's end, or the byte cap; whole frames only. */
  const readFrames = async (runId: string) => {
    let res: Response;
    try {
      res = await call("GET", `/v1/runs/${encodeURIComponent(runId)}/events`, {
        accept: "text/event-stream",
      });
    } catch (err) {
      // A run whose stream is gone still has its status; do not fail the poll for it.
      if (err instanceof PortError && err.code === "NotFound") return [];
      throw err;
    }
    const parser = createSseParser();
    const frames: SseFrame[] = [];
    if (!res.body) return frames;
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<"deadline">((resolve) => {
      timer = setTimeout(() => resolve("deadline"), windowMs);
    });
    let bytes = 0;
    try {
      for (;;) {
        const next = await Promise.race([reader.read(), deadline]);
        if (next === "deadline") break;
        if (next.done) {
          frames.push(...parser.push(decoder.decode()), ...parser.end());
          break;
        }
        bytes += next.value.byteLength;
        frames.push(...parser.push(decoder.decode(next.value, { stream: true })));
        if (bytes >= maxBytes) break;
      }
    } catch {
      // the stream broke mid-read: what arrived whole is what we have
    } finally {
      if (timer) clearTimeout(timer);
      reader.cancel().catch(() => undefined);
    }
    return frames;
  };

  const capabilities: AgentRuntimeCapabilities = { stream: false, cancel: true, resume: true };

  return {
    kind: "hermes",
    capabilities: () => capabilities,

    async probe() {
      return json(await call("GET", "/v1/capabilities"));
    },

    async submit(task: string, context: AgentRunContext, idempotencyKey: string) {
      const body: Record<string, unknown> = { input: task };
      if (context.contextIds.length > 0) {
        body.instructions = `This run is about: ${context.contextIds.join(", ")}.`;
      }
      const { id } = await startRun(body, idempotencyKey);
      // A replay may be far along already; the status read answers for both cases.
      return statusOf(encodeRef([id]), await getRun(id));
    },

    async get(ref) {
      const { id } = tail(ref);
      return statusOf(ref, await getRun(id));
    },

    async events(ref, after = 0): Promise<AgentEventBatch> {
      const { ids } = tail(ref);
      const builder = createEventBuilder(clock);
      let lastState: AgentRunState = "working";
      let lastRaw: string | null = null;
      for (const [i, id] of ids.entries()) {
        const run = await getRun(id);
        const frames = await readFrames(id);
        builder.startRun(clock(), i);
        for (const [pos, f] of frames.entries()) builder.frame(f, pos);
        builder.endRun(run.state, i < ids.length - 1, clock());
        lastState = run.state;
        lastRaw = run.rawStatus;
      }
      if (lastRaw === "unknown") {
        builder.note(
          "The runtime lost track of this run's owner; waiting for it to come back.",
          clock(),
        );
      }
      const all = builder.events();
      // The cursor is the highest seq seen, and never falls below the one the caller holds.
      const cursor = all.reduce((m, e) => Math.max(m, e.seq), after);
      return { events: all.filter((e) => e.seq > after), cursor };
    },

    async cancel(ref) {
      const { id } = tail(ref);
      const now = await getRun(id);
      if (isAgentRunFinal(now.state)) return statusOf(ref, now);
      await call("POST", `/v1/runs/${encodeURIComponent(id)}/stop`);
      return statusOf(ref, await getRun(id));
    },

    async resume(ref, message) {
      const { ids, id } = tail(ref);
      const now = await getRun(id);
      // Only a run whose turn is over continues; one still working or waiting on Hermes' own
      // approval is not paused as far as this port goes.
      if (now.state !== "completed") {
        throw new PortError("Conflict", "the run is not waiting for input");
      }
      // Resume by session (spec 060 D4): `previous_response_id` is looked up in the responses
      // store, which holds no runs, and a miss there also stops the session history load. Hermes
      // uses the run id as the session id by default, so the chain's first id stands in.
      const body: Record<string, unknown> = {
        input: message,
        session_id: now.sessionId ?? (ids[0] as string),
      };
      // Keyed on the run being continued and the message: a retried resume finds the same run.
      const key = `resume-${createHash("sha256").update(`${id}\n${message}`).digest("hex").slice(0, 32)}`;
      const next = await startRun(body, key);
      const chain = encodeRef([...ids, next.id]);
      return statusOf(chain, await getRun(next.id));
    },
  };
};
