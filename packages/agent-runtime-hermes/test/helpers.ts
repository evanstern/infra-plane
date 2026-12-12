// Test doubles: a routed fetch over recorded fixtures, and a stateful fake Hermes backend. Neither
// touches the network.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const dir = join(dirname(fileURLToPath(import.meta.url)), "fixtures");
export const fixture = (name: string): string => readFileSync(join(dir, name), "utf8");

export interface Call {
  readonly method: string;
  readonly path: string;
  readonly headers: Record<string, string>;
  readonly body: unknown;
}

export interface Reply {
  readonly status?: number;
  readonly body?: string;
  readonly headers?: Record<string, string>;
  /** Chunks of a streamed body; each is delivered as its own read. */
  readonly chunks?: readonly string[];
  /** The stream never ends (until cancelled). */
  readonly open?: boolean;
}

export type Handler = (call: Call) => Reply | Promise<Reply>;

const toResponse = (r: Reply): Response => {
  const status = r.status ?? 200;
  const enc = new TextEncoder();
  if (r.chunks) {
    const chunks = [...r.chunks];
    const stream = new ReadableStream<Uint8Array>({
      pull(c) {
        const next = chunks.shift();
        if (next !== undefined) c.enqueue(enc.encode(next));
        else if (!r.open) c.close();
        else return new Promise<void>(() => undefined);
      },
    });
    return new Response(stream, {
      status,
      headers: { "content-type": "text/event-stream", ...r.headers },
    });
  }
  return new Response(r.body ?? "", {
    status,
    headers: { "content-type": "application/json", ...r.headers },
  });
};

export const makeFetch = (handler: Handler): { fetch: typeof fetch; calls: Call[] } => {
  const calls: Call[] = [];
  const f = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((v, k) => {
      headers[k] = v;
    });
    const call: Call = {
      method: init?.method ?? "GET",
      path: url.pathname,
      headers,
      body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
    };
    calls.push(call);
    return toResponse(await handler(call));
  }) as typeof fetch;
  return { fetch: f, calls };
};

export const BASE = "https://hermes.example.internal";

interface FakeRun {
  status: string;
  sse: string;
  output: string | null;
  session: string;
}

/**
 * A stateful backend: runs start `running`, finish once their stream has been read, and `stop`
 * settles at once as cancelled. Keyed POSTs replay with 202 and the replayed header.
 */
export const createFakeHermes = (): {
  fetch: typeof fetch;
  calls: Call[];
  runs: Map<string, FakeRun>;
} => {
  const runs = new Map<string, FakeRun>();
  const keys = new Map<string, string>();
  const handler: Handler = (c) => {
    if (c.headers.authorization !== "Bearer test-key") return { status: 401, body: "{}" };
    if (c.method === "POST" && c.path === "/v1/runs") {
      const key = c.headers["idempotency-key"];
      const known = key ? keys.get(key) : undefined;
      if (known) {
        return {
          status: 202,
          headers: { "idempotency-replayed": "true" },
          body: JSON.stringify({ run_id: known, status: "started" }),
        };
      }
      const id = `run_${runs.size + 1}`;
      runs.set(id, {
        status: "running",
        sse: fixture("events-report.sse"),
        output: "Nothing needs a change.",
        session: "sess_1",
      });
      if (key) keys.set(key, id);
      return { body: JSON.stringify({ run_id: id, status: "started" }) };
    }
    const m = /^\/v1\/runs\/([^/]+)(\/events|\/stop)?$/.exec(c.path);
    const run = m?.[1] ? runs.get(m[1]) : undefined;
    if (!m || !run) return { status: 404, body: "{}" };
    if (m[2] === "/stop") {
      if (run.status === "running") run.status = "cancelled";
      return { body: JSON.stringify({ status: "stopping" }) };
    }
    if (m[2] === "/events") {
      const sse = run.sse;
      if (run.status === "running") run.status = "completed";
      return { chunks: [sse] };
    }
    return {
      body: JSON.stringify({
        object: "run",
        run_id: m[1],
        status: run.status,
        session_id: run.session,
        output: run.status === "completed" ? run.output : null,
      }),
    };
  };
  const { fetch, calls } = makeFetch(handler);
  return { fetch, calls, runs };
};
