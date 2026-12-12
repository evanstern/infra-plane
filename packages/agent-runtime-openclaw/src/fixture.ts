// A fixture OpenClaw gateway (spec 079 D5): the WebSocket frames the adapter exchanges, over `ws`,
// with a scripted agent. Used by the package's contract suite; nothing here is OpenClaw's code.
//
// Progress is driven by requests, not timers: a run starts on chat.send and moves one step on each
// chat.history for its session (start and a tool call; the tool's result; the final message), every
// frame of a step sent before the history answer. A chat.abort ends an active run as aborted.
import { type WebSocket, WebSocketServer } from "ws";

export interface OpenClawFixtureOptions {
  /** The token the gateway accepts. Default `fixture-token`. */
  readonly token?: string;
}

interface FixtureRun {
  runId: string;
  step: number;
  active: boolean;
}

interface FixtureSession {
  key: string;
  agentId: string | null;
  runs: FixtureRun[];
  sent: Map<string, string>;
  messages: { role: string; content: string }[];
  subscribers: Set<WebSocket>;
}

export interface OpenClawFixture {
  readonly token: string;
  readonly sessions: Map<string, FixtureSession>;
  /** Every request seen, by method. */
  readonly requests: string[];
  listen(port?: number, host?: string): Promise<{ url: string; port: number }>;
  /** Closes every client socket, as a dropped connection would. */
  dropConnections(): void;
  close(): Promise<void>;
}

export const createOpenClawFixture = (opts: OpenClawFixtureOptions = {}): OpenClawFixture => {
  const token = opts.token ?? "fixture-token";
  const sessions = new Map<string, FixtureSession>();
  const requests: string[] = [];
  let server: WebSocketServer | null = null;
  let runCount = 0;

  const event = (ws: WebSocket, name: string, payload: Record<string, unknown>): void => {
    ws.send(JSON.stringify({ type: "event", event: name, payload }));
  };
  const toSubscribers = (
    s: FixtureSession,
    name: string,
    payload: Record<string, unknown>,
  ): void => {
    for (const ws of s.subscribers) if (ws.readyState === ws.OPEN) event(ws, name, payload);
  };

  const step = (s: FixtureSession, run: FixtureRun): void => {
    const base = { runId: run.runId, sessionKey: s.key };
    if (run.step === 0) {
      toSubscribers(s, "agent", { ...base, stream: "lifecycle", data: { phase: "start" } });
      toSubscribers(s, "agent", {
        ...base,
        stream: "tool",
        data: { phase: "start", name: "get_vm", toolCallId: "call-1", args: { vmid: 101 } },
      });
    } else if (run.step === 1) {
      toSubscribers(s, "agent", {
        ...base,
        stream: "tool",
        data: {
          phase: "result",
          name: "get_vm",
          toolCallId: "call-1",
          result: { vmid: 101, status: "running" },
        },
      });
    } else {
      const text = "Checked vm:101: nothing needs a change.";
      s.messages.push({ role: "assistant", content: text });
      run.active = false;
      toSubscribers(s, "chat", {
        ...base,
        state: "final",
        message: { role: "assistant", content: [{ type: "text", text }] },
      });
    }
    run.step += 1;
  };

  const handle = (ws: WebSocket, frame: Record<string, unknown>): boolean => {
    const id = String(frame.id ?? "");
    const method = String(frame.method ?? "");
    const params = (frame.params ?? {}) as Record<string, unknown>;
    requests.push(method);
    const ok = (payload: unknown): boolean => {
      ws.send(JSON.stringify({ type: "res", id, ok: true, payload }));
      return true;
    };
    const fail = (code: string, message: string): boolean => {
      ws.send(JSON.stringify({ type: "res", id, ok: false, error: { code, message } }));
      return false;
    };
    if (method === "connect") {
      const auth = (params.auth ?? {}) as { token?: string };
      if (auth.token !== token) return fail("UNAUTHORIZED", "invalid token");
      return ok({ type: "hello-ok", protocol: 4, server: { version: "fixture", connId: "c1" } });
    }
    if (method === "health") return ok({ ok: true });
    const key = String(params.key ?? params.sessionKey ?? "");
    if (method === "sessions.create") {
      if (!sessions.has(key)) {
        sessions.set(key, {
          key,
          agentId: typeof params.agentId === "string" ? params.agentId : null,
          runs: [],
          sent: new Map(),
          messages: [],
          subscribers: new Set(),
        });
      }
      return ok({ key });
    }
    const s = sessions.get(key);
    if (!s) return fail("NOT_FOUND", "unknown session");
    if (method === "sessions.messages.subscribe") {
      s.subscribers.add(ws);
      return ok({ key, agentId: s.agentId });
    }
    if (method === "chat.send") {
      const idem = String(params.idempotencyKey ?? "");
      const prior = s.sent.get(idem);
      if (prior) return ok({ runId: prior, status: "in_flight" });
      const run: FixtureRun = { runId: `run-${++runCount}`, step: 0, active: true };
      s.runs.push(run);
      s.sent.set(idem, run.runId);
      s.messages.push({ role: "user", content: String(params.message ?? "") });
      return ok({ runId: run.runId, status: "started" });
    }
    if (method === "chat.history") {
      const run = s.runs.find((r) => r.active);
      if (run) step(s, run);
      return ok({
        sessionKey: key,
        messages: s.messages,
        sessionInfo: { hasActiveRun: s.runs.some((r) => r.active) },
      });
    }
    if (method === "chat.abort") {
      const run = s.runs.find((r) => r.active);
      if (!run) return ok({ aborted: false, status: "no-active-run", runIds: [] });
      run.active = false;
      toSubscribers(s, "chat", { runId: run.runId, sessionKey: key, state: "aborted" });
      return ok({ aborted: true, status: "aborted", runIds: [run.runId] });
    }
    return fail("INVALID_REQUEST", `unknown method ${method}`);
  };

  return {
    token,
    sessions,
    requests,
    async listen(port = 0, host = "127.0.0.1") {
      const wss = new WebSocketServer({ port, host });
      server = wss;
      wss.on("connection", (ws) => {
        event(ws, "connect.challenge", { nonce: "n", ts: Date.now() });
        ws.on("message", (raw) => {
          try {
            const frame: unknown = JSON.parse(raw.toString());
            if (
              typeof frame === "object" &&
              frame !== null &&
              (frame as { type?: string }).type === "req"
            ) {
              handle(ws, frame as Record<string, unknown>);
            }
          } catch {
            ws.close(1007, "invalid JSON");
          }
        });
      });
      await new Promise<void>((resolve, reject) => {
        wss.once("listening", resolve);
        wss.once("error", reject);
      });
      const addr = wss.address();
      const actual = typeof addr === "object" && addr ? addr.port : port;
      return { url: `ws://${host}:${actual}`, port: actual };
    },
    dropConnections() {
      for (const c of server?.clients ?? []) c.terminate();
    },
    async close() {
      const wss = server;
      server = null;
      if (!wss) return;
      for (const c of wss.clients) c.terminate();
      await new Promise<void>((resolve) => wss.close(() => resolve()));
    },
  };
};
