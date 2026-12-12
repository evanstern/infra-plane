// OpenClaw adapter for the agent-runtime port (ADR-0072, spec 079 D3). OpenClaw runs agents behind
// a gateway that speaks JSON frames over one WebSocket. A run is a session: the session key is the
// ref, derived from the idempotency key, so a replayed submit finds the same session and the
// gateway's own chat.send idempotency stops a second turn.
//
// Streamed (`stream: true`): the adapter keeps one operator socket, subscribes to each run's
// session, and buffers its events (tool start and end, the final assistant message, lifecycle).
// `events` serves the buffer. Every `get` and `events` on a live run also asks the gateway for
// chat.history: frames arrive in order on one socket, so everything the gateway sent before that
// answer is already buffered (a poll never races the stream), and a run whose events were missed
// (the socket dropped) is settled from the history's `hasActiveRun`.
//
// The socket drops: the next request reconnects once and subscribes again; if that fails, `get`
// reports the last known state and `events` reports one `error` event.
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
import WebSocket from "ws";
import {
  asArguments,
  CHAT_STATE,
  CLIENT,
  ERROR_CODE,
  EVENT,
  FIELD,
  isRecord,
  METHOD,
  PHASE,
  PLAN_ID,
  PLAN_TOOL,
  PROTOCOL,
  pick,
  pickRecord,
  pickString,
  STREAM,
  summarize,
  textOf,
} from "./fields.js";

export interface OpenClawAgentRuntimeOptions {
  /** Gateway URL: ws://, wss://, http:// or https:// (the last two are used as ws and wss). */
  readonly url: string;
  /** Shared gateway token. Sent only in the connect frame; never logged or put in errors. */
  readonly token: string;
  /** The agent id to run tasks as; the gateway's default agent when absent. */
  readonly agent?: string | undefined;
  readonly clock?: () => Date;
  /** Longest wait for the socket to open and the handshake to finish. Default 5000 ms. */
  readonly connectTimeoutMs?: number;
  /** Longest wait for one response. Default 15000 ms. */
  readonly requestTimeoutMs?: number;
  /** Events kept per run; the oldest are dropped. Default 2000. */
  readonly maxEventsPerRun?: number;
}

export interface OpenClawAgentRuntime extends AgentRuntimePort {
  /** The gateway's `health` read: a cheap check for Settings → Check. */
  probe(): Promise<void>;
  /** Closes the socket. */
  close(): Promise<void>;
}

type NewEvent = AgentRunEvent extends infer E
  ? E extends unknown
    ? Omit<E, "seq" | "at">
    : never
  : never;

interface Buf {
  readonly ref: string;
  runId: string | null;
  state: AgentRunState;
  result: string | null;
  seq: number;
  events: AgentRunEvent[];
  readonly tools: Map<string, { name: string; args: Record<string, unknown> }>;
  /** Events may have been missed (reconnect, or a ref found again after a restart). */
  resync: boolean;
  lostNoted: boolean;
}

const hash = (s: string): string => createHash("sha256").update(s).digest("hex").slice(0, 32);

export const sessionKeyFor = (idempotencyKey: string): string =>
  `infra-plane-${hash(idempotencyKey)}`;

const wsUrl = (url: string): string => url.replace(/^http/i, "ws");

const errorCode = (err: unknown): PortError["code"] => {
  const text = isRecord(err)
    ? `${pickString(err, ["code"]) ?? ""} ${pickString(err, ["message"]) ?? ""}`
    : "";
  if (ERROR_CODE.notFound.test(text)) return "NotFound";
  if (ERROR_CODE.forbidden.test(text)) return "Forbidden";
  if (ERROR_CODE.conflict.test(text)) return "Conflict";
  if (ERROR_CODE.unavailable.test(text)) return "Unreachable";
  return "Invalid";
};

const UNREACHABLE = "the agent runtime could not be reached";

export const createOpenClawAgentRuntime = (
  opts: OpenClawAgentRuntimeOptions,
): OpenClawAgentRuntime => {
  const clock = opts.clock ?? (() => new Date());
  const url = wsUrl(opts.url);
  const connectMs = opts.connectTimeoutMs ?? 5000;
  const requestMs = opts.requestTimeoutMs ?? 15000;
  const maxEvents = opts.maxEventsPerRun ?? 2000;
  const bufs = new Map<string, Buf>();
  const pending = new Map<
    string,
    { resolve: (v: unknown) => void; reject: (e: unknown) => void; timer: NodeJS.Timeout }
  >();
  let sock: WebSocket | null = null;
  let ready: Promise<WebSocket> | null = null;
  let nextId = 0;

  const push = (buf: Buf, e: NewEvent): void => {
    buf.seq += 1;
    buf.events.push({ ...e, seq: buf.seq, at: clock() } as AgentRunEvent);
    if (buf.events.length > maxEvents) buf.events.splice(0, buf.events.length - maxEvents);
  };

  const setState = (buf: Buf, state: AgentRunState): void => {
    if (buf.state === state) return;
    buf.state = state;
    push(buf, { type: "status", state });
  };

  const bufFor = (key: string | null, runId: string | null): Buf | undefined => {
    if (key !== null && bufs.has(key)) return bufs.get(key);
    if (runId !== null) for (const b of bufs.values()) if (b.runId === runId) return b;
    return undefined;
  };

  /** One gateway event into its run's buffer. */
  const onEvent = (name: string, payload: unknown): void => {
    const p = isRecord(payload) ? payload : {};
    const buf = bufFor(pickString(p, FIELD.sessionKey), pickString(p, FIELD.runId));
    if (!buf || isAgentRunFinal(buf.state)) return;
    if (name === EVENT.chat) {
      const state = CHAT_STATE[pickString(p, FIELD.state) ?? ""];
      if (state === undefined || state === "delta") return;
      if (state === "completed") {
        const text = textOf(pick(p, FIELD.message));
        if (text !== "") {
          push(buf, { type: "message", text });
          buf.result = text;
        }
      } else if (state === "failed") {
        const msg = pickString(p, FIELD.errorMessage) ?? "the run failed";
        push(buf, { type: "error", message: summarize(msg, 300) });
      }
      setState(buf, state);
      return;
    }
    if (name !== EVENT.agent) return;
    const stream = pickString(p, FIELD.stream);
    const data = pickRecord(p, FIELD.data);
    const phase = pickString(data, FIELD.phase) ?? "";
    if (stream === STREAM.lifecycle) {
      if ((PHASE.runStart as readonly string[]).includes(phase) && buf.state === "submitted") {
        setState(buf, "working");
      }
      return;
    }
    if (stream !== STREAM.tool) return;
    if (buf.state === "submitted") setState(buf, "working");
    const toolName = pickString(data, FIELD.toolName) ?? "tool";
    const callId = pickString(data, FIELD.toolCallId) ?? toolName;
    if ((PHASE.toolStart as readonly string[]).includes(phase)) {
      const args = asArguments(pick(data, FIELD.toolArgs));
      buf.tools.set(callId, { name: toolName, args });
      push(buf, { type: "tool.started", name: toolName, arguments: args });
    } else if ((PHASE.toolEnd as readonly string[]).includes(phase)) {
      const started = buf.tools.get(callId);
      buf.tools.delete(callId);
      const result = pick(data, FIELD.toolResult);
      const name2 = started?.name ?? toolName;
      push(buf, {
        type: "tool.completed",
        name: name2,
        arguments: started?.args ?? {},
        summary: summarize(result),
      });
      if (PLAN_TOOL.test(name2)) {
        const planId = PLAN_ID.exec(
          typeof result === "string" ? result : JSON.stringify(result ?? ""),
        );
        if (planId) push(buf, { type: "plan.proposed", planId: planId[0] });
      }
    }
  };

  const onClose = (ws: WebSocket): void => {
    if (sock !== ws) return;
    sock = null;
    ready = null;
    for (const [id, p] of pending) {
      clearTimeout(p.timer);
      p.reject(new PortError("Unreachable", UNREACHABLE));
      pending.delete(id);
    }
    for (const b of bufs.values()) if (!isAgentRunFinal(b.state)) b.resync = true;
  };

  const open = (): Promise<WebSocket> => {
    if (ready) return ready;
    const attempt = new Promise<WebSocket>((resolve, reject) => {
      let ws: WebSocket;
      try {
        ws = new WebSocket(url, { handshakeTimeout: connectMs });
      } catch (cause) {
        reject(new PortError("Unreachable", UNREACHABLE, { cause }));
        return;
      }
      let settled = false;
      let connectId: string | null = null;
      let challengeTimer: NodeJS.Timeout | undefined;
      const overall = setTimeout(() => fail(new PortError("Unreachable", UNREACHABLE)), connectMs);
      const fail = (err: unknown): void => {
        if (settled) return;
        settled = true;
        clearTimeout(overall);
        if (challengeTimer) clearTimeout(challengeTimer);
        if (sock === ws) sock = null;
        ready = null;
        try {
          ws.terminate();
        } catch {
          // already closed
        }
        reject(
          err instanceof PortError
            ? err
            : new PortError("Unreachable", UNREACHABLE, { cause: err }),
        );
      };
      const sendConnect = (): void => {
        if (connectId !== null || ws.readyState !== WebSocket.OPEN) return;
        connectId = `c${++nextId}`;
        ws.send(
          JSON.stringify({
            type: "req",
            id: connectId,
            method: METHOD.connect,
            params: {
              minProtocol: PROTOCOL.min,
              maxProtocol: PROTOCOL.max,
              client: {
                id: CLIENT.id,
                version: "0.0.0",
                platform: CLIENT.platform,
                mode: CLIENT.mode,
              },
              role: CLIENT.role,
              scopes: CLIENT.scopes,
              caps: [],
              commands: [],
              permissions: {},
              auth: { token: opts.token },
            },
          }),
        );
      };
      ws.on("error", (cause) => fail(cause));
      ws.on("open", () => {
        // The gateway speaks first (connect.challenge); an older one may not.
        challengeTimer = setTimeout(sendConnect, 500);
      });
      ws.on("close", () => {
        fail(new PortError("Unreachable", UNREACHABLE));
        onClose(ws);
      });
      ws.on("message", (raw) => {
        let frame: unknown;
        try {
          frame = JSON.parse(raw.toString());
        } catch {
          return;
        }
        if (!isRecord(frame)) return;
        if (frame.type === "event" && typeof frame.event === "string") {
          if (frame.event === EVENT.challenge) sendConnect();
          else if (settled) onEvent(frame.event, frame.payload);
          return;
        }
        if (frame.type !== "res" || typeof frame.id !== "string") return;
        if (frame.id === connectId && !settled) {
          if (frame.ok === true) {
            settled = true;
            clearTimeout(overall);
            if (challengeTimer) clearTimeout(challengeTimer);
            sock = ws;
            resolve(ws);
          } else {
            const code = errorCode(frame.error);
            fail(
              new PortError(
                code === "Invalid" ? "Forbidden" : code,
                "the agent runtime refused the connection",
              ),
            );
          }
          return;
        }
        const p = pending.get(frame.id);
        if (!p) return;
        pending.delete(frame.id);
        clearTimeout(p.timer);
        if (frame.ok === true) p.resolve(frame.payload);
        else {
          p.reject(new PortError(errorCode(frame.error), "the agent runtime refused the request"));
        }
      });
    });
    ready = attempt;
    attempt.then(
      async () => {
        // A new connection: observe every run still going.
        for (const b of bufs.values()) {
          if (isAgentRunFinal(b.state)) continue;
          await send(METHOD.subscribe, { key: b.ref }).catch(() => undefined);
        }
      },
      () => undefined,
    );
    return attempt;
  };

  /** One request on an open socket. */
  const send = async (method: string, params: unknown): Promise<unknown> => {
    const ws = sock ?? (await open());
    return new Promise<unknown>((resolve, reject) => {
      const id = `r${++nextId}`;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new PortError("Unreachable", UNREACHABLE));
      }, requestMs);
      pending.set(id, { resolve, reject, timer });
      try {
        ws.send(JSON.stringify({ type: "req", id, method, params }));
      } catch (cause) {
        pending.delete(id);
        clearTimeout(timer);
        reject(new PortError("Unreachable", UNREACHABLE, { cause }));
      }
    });
  };

  /** A request that reconnects once when the socket is gone. */
  const rpc = async (method: string, params: unknown): Promise<Record<string, unknown>> => {
    let out: unknown;
    try {
      out = await send(method, params);
    } catch (err) {
      if (!(err instanceof PortError) || err.code !== "Unreachable") throw err;
      out = await send(method, params);
    }
    return isRecord(out) ? out : {};
  };

  const statusOf = (buf: Buf): AgentRunStatus => ({
    ref: buf.ref,
    state: buf.state,
    result: buf.state === "working" || buf.state === "submitted" ? null : buf.result,
  });

  const lastAssistant = (history: Record<string, unknown>): string | null => {
    const msgs = pick(history, FIELD.messages);
    if (!Array.isArray(msgs)) return null;
    const texts = msgs
      .filter((m) => isRecord(m) && pickString(m, FIELD.role) === "assistant")
      .map((m) => textOf(m))
      .filter((t) => t !== "");
    return texts.at(-1) ?? null;
  };

  /** Asks for the session's history, which also flushes every frame sent before its answer. */
  const readHistory = async (key: string): Promise<{ active: boolean; last: string | null }> => {
    const h = await rpc(METHOD.history, { sessionKey: key, limit: 20 });
    const info = pickRecord(h, FIELD.sessionInfo);
    return { active: pick(info, FIELD.hasActiveRun) === true, last: lastAssistant(h) };
  };

  /** Brings a live run up to date. A gateway that cannot be reached leaves the last known state. */
  const sync = async (buf: Buf): Promise<void> => {
    if (isAgentRunFinal(buf.state)) return;
    try {
      const h = await readHistory(buf.ref);
      if (buf.resync && !isAgentRunFinal(buf.state)) {
        buf.resync = false;
        await send(METHOD.subscribe, { key: buf.ref }).catch(() => undefined);
        if (!h.active) {
          if (h.last && buf.result === null) {
            push(buf, { type: "message", text: h.last });
            buf.result = h.last;
          }
          setState(buf, "completed");
        }
      }
    } catch (err) {
      if (!(err instanceof PortError) || err.code !== "Unreachable") throw err;
      if (!buf.lostNoted) {
        buf.lostNoted = true;
        push(buf, { type: "error", message: "the connection to the runtime was lost" });
      }
    }
  };

  /** The run's buffer: in memory, or rebuilt from the gateway when the ref is from before a restart. */
  const bufferOf = async (ref: string): Promise<Buf> => {
    const known = bufs.get(ref);
    if (known) return known;
    if (ref.trim() === "") throw new PortError("NotFound", "no such run");
    const h = await readHistory(ref);
    const buf: Buf = {
      ref,
      runId: null,
      state: h.active ? "working" : "completed",
      result: h.active ? null : h.last,
      seq: 0,
      events: [],
      tools: new Map(),
      resync: false,
      lostNoted: false,
    };
    push(buf, { type: "status", state: buf.state });
    if (!h.active && h.last) push(buf, { type: "message", text: h.last });
    bufs.set(ref, buf);
    if (h.active) await send(METHOD.subscribe, { key: ref }).catch(() => undefined);
    return buf;
  };

  const capabilities: AgentRuntimeCapabilities = { stream: true, cancel: true, resume: true };

  return {
    kind: "openclaw",
    capabilities: () => capabilities,

    async probe() {
      await rpc(METHOD.health, {});
    },

    async close() {
      const ws = sock;
      sock = null;
      ready = null;
      for (const [id, p] of pending) {
        clearTimeout(p.timer);
        pending.delete(id);
        p.reject(new PortError("Unreachable", UNREACHABLE));
      }
      if (!ws) return;
      await new Promise<void>((resolve) => {
        ws.once("close", () => resolve());
        ws.terminate();
      });
    },

    async submit(task: string, context: AgentRunContext, idempotencyKey: string) {
      const ref = sessionKeyFor(idempotencyKey);
      const known = bufs.get(ref);
      if (known) {
        await sync(known);
        return statusOf(known);
      }
      await rpc(METHOD.createSession, {
        key: ref,
        ...(opts.agent ? { agentId: opts.agent } : {}),
        idempotencyKey: hash(`create:${idempotencyKey}`),
      });
      const buf: Buf = {
        ref,
        runId: null,
        state: "submitted",
        result: null,
        seq: 0,
        events: [],
        tools: new Map(),
        resync: false,
        lostNoted: false,
      };
      push(buf, { type: "status", state: "submitted" });
      bufs.set(ref, buf);
      // Observe before the turn starts, so no frame of it is missed.
      await rpc(METHOD.subscribe, { key: ref });
      const message =
        context.contextIds.length > 0
          ? `${task}\n\nThis run is about: ${context.contextIds.join(", ")}.`
          : task;
      try {
        const ack = await rpc(METHOD.send, {
          sessionKey: ref,
          message,
          idempotencyKey: hash(`send:${idempotencyKey}`),
        });
        buf.runId = pickString(ack, FIELD.runId);
      } catch (err) {
        bufs.delete(ref);
        throw err;
      }
      return statusOf(buf);
    },

    async get(ref) {
      const buf = await bufferOf(ref);
      await sync(buf);
      return statusOf(buf);
    },

    async events(ref, after = 0): Promise<AgentEventBatch> {
      const buf = await bufferOf(ref);
      await sync(buf);
      const cursor = buf.events.reduce((m, e) => Math.max(m, e.seq), after);
      return { events: buf.events.filter((e) => e.seq > after), cursor };
    },

    async cancel(ref) {
      const buf = await bufferOf(ref);
      await sync(buf);
      if (isAgentRunFinal(buf.state)) return statusOf(buf);
      const out = await rpc(METHOD.abort, {
        sessionKey: ref,
        ...(buf.runId ? { runId: buf.runId } : {}),
      });
      // The `aborted` chat event precedes the answer; if it did not come, the answer settles it.
      if (!isAgentRunFinal(buf.state) && out.aborted !== false) setState(buf, "canceled");
      return statusOf(buf);
    },

    async resume(ref, message) {
      const buf = await bufferOf(ref);
      await sync(buf);
      // Only a run whose turn is over continues, with a follow-up turn in the same session.
      if (buf.state !== "completed") {
        throw new PortError("Conflict", "the run is not waiting for input");
      }
      const ack = await rpc(METHOD.send, {
        sessionKey: ref,
        message,
        idempotencyKey: hash(`resume:${ref}:${buf.seq}:${message}`),
      });
      buf.runId = pickString(ack, FIELD.runId) ?? buf.runId;
      buf.result = null;
      setState(buf, "working");
      return statusOf(buf);
    },
  };
};
