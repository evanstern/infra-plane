// Thin Docker Engine API client on node:http and node:https, for a read-limited relay (research R2).
// Only the allow-listed calls can be made; anything else is refused before a socket is opened.
// Every failure leaves here as a PortError; the bearer token never appears in a message.
import type { IncomingMessage } from "node:http";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { PortError } from "@infra-plane/core";

export interface EngineTlsOptions {
  /** PEM bundle that signed the server certificate. */
  readonly ca?: string;
  /** Client certificate and key, for mTLS. */
  readonly cert?: string;
  readonly key?: string;
}

export interface EngineClientOptions {
  /** Origin of the relay or engine, for example "https://docker-example-01.example.internal:2376". */
  readonly baseUrl: string;
  /** Sent as `Authorization: Bearer <token>` when set. */
  readonly token?: string;
  readonly tls?: EngineTlsOptions;
  readonly timeoutMs?: number;
}

export interface EngineResponse {
  readonly status: number;
  readonly body: Buffer;
}

export interface EngineClient {
  /** One request, whole response. 304 is returned, not thrown. */
  request(
    method: string,
    path: string,
    query?: Record<string, string | number>,
  ): Promise<EngineResponse>;
  /** A streaming GET (log follow): resolves once the response starts; chunks arrive on `onData`. */
  stream(
    path: string,
    query: Record<string, string | number>,
    signal: AbortSignal,
  ): Promise<AsyncIterable<Buffer>>;
}

const ID = "[A-Za-z0-9][A-Za-z0-9_.-]*";
/** The only calls the adapter may make: the relay allows exactly these. */
const ALLOWED: readonly { method: "GET" | "POST"; path: RegExp }[] = [
  { method: "GET", path: /^\/_ping$/ },
  { method: "GET", path: /^\/version$/ },
  { method: "GET", path: /^\/containers\/json$/ },
  { method: "GET", path: new RegExp(`^/containers/${ID}/json$`) },
  { method: "GET", path: new RegExp(`^/containers/${ID}/logs$`) },
  { method: "GET", path: /^\/volumes$/ },
  { method: "GET", path: /^\/networks$/ },
  { method: "POST", path: new RegExp(`^/containers/${ID}/(restart|stop)$`) },
];

export const isAllowedCall = (method: string, path: string): boolean =>
  ALLOWED.some((a) => a.method === method && a.path.test(path));

const DEFAULT_TIMEOUT_MS = 10_000;

export const createEngineClient = (opts: EngineClientOptions): EngineClient => {
  const base = new URL(opts.baseUrl);
  const secure = base.protocol === "https:";
  const prefix = base.pathname.replace(/\/+$/, "");
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  const refuse = (method: string, path: string): never => {
    throw new PortError("Forbidden", `the call ${method} ${path} is not allowed`);
  };

  const unreachable = (err: unknown): PortError => {
    const code = (err as { code?: unknown }).code;
    const reason =
      err instanceof Error && err.message === "timeout"
        ? `timed out after ${timeoutMs} ms`
        : typeof code === "string"
          ? code
          : "connection failed";
    return new PortError("Unreachable", `runtime host unreachable: ${reason}`);
  };

  const open = (
    method: "GET" | "POST",
    path: string,
    query: Record<string, string | number> | undefined,
    signal?: AbortSignal,
  ) => {
    const qs = new URLSearchParams(
      Object.entries(query ?? {}).map(([k, v]) => [k, String(v)]),
    ).toString();
    const headers: Record<string, string> = { Accept: "*/*" };
    if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
    if (method === "POST") headers["Content-Length"] = "0";
    const common = {
      method,
      hostname: base.hostname,
      port: base.port === "" ? (secure ? 443 : 80) : Number(base.port),
      path: `${prefix}${path}${qs === "" ? "" : `?${qs}`}`,
      headers,
      ...(signal ? { signal } : {}),
    };
    return secure
      ? httpsRequest({
          ...common,
          ...(opts.tls?.ca !== undefined ? { ca: opts.tls.ca } : {}),
          ...(opts.tls?.cert !== undefined ? { cert: opts.tls.cert } : {}),
          ...(opts.tls?.key !== undefined ? { key: opts.tls.key } : {}),
          rejectUnauthorized: true,
        })
      : httpRequest(common);
  };

  return {
    async request(method, path, query) {
      if (!isAllowedCall(method, path)) return refuse(method, path);
      const verb = method as "GET" | "POST";
      try {
        return await new Promise<EngineResponse>((resolve, reject) => {
          const req = open(verb, path, query);
          const timer = setTimeout(() => req.destroy(new Error("timeout")), timeoutMs);
          req.on("response", (res: IncomingMessage) => {
            const chunks: Buffer[] = [];
            res.on("data", (c: Buffer) => chunks.push(c));
            res.on("end", () => {
              clearTimeout(timer);
              resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks) });
            });
            res.on("error", (e) => {
              clearTimeout(timer);
              reject(e);
            });
          });
          req.on("error", (e) => {
            clearTimeout(timer);
            reject(e);
          });
          req.end();
        });
      } catch (err) {
        throw unreachable(err);
      }
    },

    async stream(path, query, signal) {
      if (!isAllowedCall("GET", path)) return refuse("GET", path);
      const res = await new Promise<IncomingMessage>((resolve, reject) => {
        const req = open("GET", path, query, signal);
        const timer = setTimeout(() => req.destroy(new Error("timeout")), timeoutMs);
        req.on("response", (r: IncomingMessage) => {
          clearTimeout(timer);
          resolve(r);
        });
        req.on("error", (e) => {
          clearTimeout(timer);
          reject(e);
        });
        req.end();
      }).catch((err: unknown) => {
        if (signal.aborted) return null;
        throw unreachable(err);
      });
      if (res === null) return (async function* () {})();
      if (res.statusCode !== 200) {
        const chunks: Buffer[] = [];
        for await (const c of res) chunks.push(c as Buffer);
        throw statusError(res.statusCode ?? 0, Buffer.concat(chunks));
      }
      return (async function* () {
        try {
          for await (const c of res) yield c as Buffer;
        } catch (err) {
          if (!signal.aborted) throw unreachable(err);
        }
      })();
    },
  };
};

const messageOf = (body: Buffer): string => {
  const raw = body.toString("utf8").trim();
  try {
    const j = JSON.parse(raw) as { message?: unknown };
    if (typeof j.message === "string") return j.message.slice(0, 300);
  } catch {
    // not JSON: the relay answers in plain text
  }
  return raw.slice(0, 300);
};

/** Maps a non-success Engine or relay answer to a PortError. Never includes the token. */
export const statusError = (
  status: number,
  body: Buffer,
  opts: { forbiddenAs?: "Forbidden" | "Unsupported" } = {},
): PortError => {
  const text = messageOf(body);
  if (status === 401) return new PortError("Forbidden", "authentication failed");
  if (status === 403) {
    return new PortError(
      opts.forbiddenAs ?? "Forbidden",
      opts.forbiddenAs === "Unsupported"
        ? "the relay does not allow this call"
        : `the relay refused the call${text ? `: ${text}` : ""}`,
    );
  }
  if (status === 404) return new PortError("NotFound", text || "not found");
  if (status === 409) return new PortError("Conflict", text || "conflict");
  if (status === 400) return new PortError("Invalid", text || "invalid request");
  return new PortError("Unreachable", `runtime host error ${status}${text ? `: ${text}` : ""}`);
};
