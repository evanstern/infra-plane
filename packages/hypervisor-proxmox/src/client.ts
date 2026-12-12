// Thin Proxmox VE API client on node:https / node:http (R2). No dependencies.
// Every failure leaves here as a PortError; the token secret never appears in a message.
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { PortError } from "@infra-plane/core";

export interface PveClientOptions {
  /** Origin of the API, for example "https://pve.example.internal:8006". "/api2/json" is added. */
  readonly baseUrl: string;
  /** For example "infra-plane@pve!ci". */
  readonly tokenId: string;
  readonly tokenSecret: string;
  /** PEM bundle that signed the server certificate. */
  readonly ca?: string;
  readonly insecureTls?: boolean;
  readonly timeoutMs?: number;
}

/** A form value: a list is sent as the parameter repeated, as PVE reads array parameters. */
export type PveFormValue = string | number | readonly string[];

export interface PveClient {
  get(path: string, query?: Record<string, string | number>): Promise<unknown>;
  post(path: string, form?: Record<string, PveFormValue>): Promise<unknown>;
  /** PUT with a form body, as PVE expects. Used by disk resize (spec 062). */
  put(path: string, form?: Record<string, PveFormValue>): Promise<unknown>;
  /** DELETE; parameters ride the query string, as PVE expects. Used by the restore-drill adapter. */
  delete(path: string, query?: Record<string, string | number>): Promise<unknown>;
}

interface RawResponse {
  readonly status: number;
  readonly statusMessage: string;
  readonly body: string;
}

const DEFAULT_TIMEOUT_MS = 10_000;

const redact = (text: string, secrets: readonly string[]): string => {
  let safe = text;
  for (const secret of secrets) if (secret !== "") safe = safe.split(secret).join("[redacted]");
  return safe.length > 300 ? `${safe.slice(0, 300)}…` : safe;
};

/** Best human-readable message from a PVE error response. */
const errorText = (res: RawResponse): string => {
  const parts = [res.statusMessage];
  try {
    const json = JSON.parse(res.body) as { message?: unknown; errors?: unknown };
    if (typeof json.message === "string") parts.push(json.message);
    if (json.errors && typeof json.errors === "object") {
      for (const [k, v] of Object.entries(json.errors)) parts.push(`${k}: ${String(v)}`);
    }
  } catch {
    if (res.body.length > 0 && res.body.length < 300) parts.push(res.body);
  }
  return parts.filter((p) => p !== "").join(" - ");
};

const mapStatus = (res: RawResponse, secrets: readonly string[]): PortError => {
  const text = redact(errorText(res), secrets);
  if (res.status === 401) return new PortError("Forbidden", "authentication failed");
  if (res.status === 403) return new PortError("Forbidden", text || "permission denied");
  if (res.status === 404 || /does not exist|no such (task|file)/i.test(text)) {
    return new PortError("NotFound", text || "not found");
  }
  if (/locked|can't lock file|got lock timeout/i.test(text)) return new PortError("Conflict", text);
  if (res.status === 400) return new PortError("Invalid", text || "invalid parameter");
  return new PortError("Unreachable", `hypervisor error ${res.status}: ${text}`);
};

export type PveConnectionOptions = Pick<
  PveClientOptions,
  "baseUrl" | "ca" | "insecureTls" | "timeoutMs"
>;

/**
 * The client over any authentication: `headers` ride every request and each of `secrets` is
 * scrubbed from every error message. The token client and the console's ticket client (spec 062)
 * are built on it.
 */
export const createRawPveClient = (
  opts: PveConnectionOptions,
  headers: Readonly<Record<string, string>>,
  secrets: readonly string[],
): PveClient => {
  const base = new URL(opts.baseUrl);
  const secure = base.protocol === "https:";
  const prefix = `${base.pathname.replace(/\/+$/, "").replace(/\/api2\/json$/, "")}/api2/json`;
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  const send = (
    method: "GET" | "POST" | "PUT" | "DELETE",
    path: string,
    params: Record<string, PveFormValue> | undefined,
  ): Promise<RawResponse> =>
    new Promise((resolve, reject) => {
      const qs = new URLSearchParams(
        Object.entries(method === "POST" || method === "PUT" ? {} : (params ?? {})).map(
          ([k, v]) => [k, String(v)] as [string, string],
        ),
      ).toString();
      const form =
        method === "POST" || method === "PUT"
          ? new URLSearchParams(
              Object.entries(params ?? {}).flatMap(([k, v]): [string, string][] =>
                typeof v === "string" || typeof v === "number"
                  ? [[k, String(v)]]
                  : v.map((x): [string, string] => [k, x]),
              ),
            ).toString()
          : "";
      const reqHeaders: Record<string, string> = { ...headers, Accept: "application/json" };
      if (method === "POST" || method === "PUT") {
        reqHeaders["Content-Type"] = "application/x-www-form-urlencoded";
        reqHeaders["Content-Length"] = String(Buffer.byteLength(form));
      }
      const common = {
        method,
        hostname: base.hostname,
        port: base.port === "" ? (secure ? 443 : 80) : Number(base.port),
        path: `${prefix}${path}${qs === "" ? "" : `?${qs}`}`,
        headers: reqHeaders,
      };
      const req = secure
        ? httpsRequest({
            ...common,
            ...(opts.ca !== undefined ? { ca: opts.ca } : {}),
            rejectUnauthorized: opts.insecureTls !== true,
          })
        : httpRequest(common);
      const timer = setTimeout(() => req.destroy(new Error("timeout")), timeoutMs);
      req.on("response", (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => {
          clearTimeout(timer);
          resolve({
            status: res.statusCode ?? 0,
            statusMessage: res.statusMessage ?? "",
            body: Buffer.concat(chunks).toString("utf8"),
          });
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
      req.end(method === "POST" || method === "PUT" ? form : undefined);
    });

  const call = async (
    method: "GET" | "POST" | "PUT" | "DELETE",
    path: string,
    params?: Record<string, PveFormValue>,
  ): Promise<unknown> => {
    let res: RawResponse;
    try {
      res = await send(method, path, params);
    } catch (err) {
      const code = (err as { code?: unknown }).code;
      const reason =
        err instanceof Error && err.message === "timeout"
          ? `timed out after ${timeoutMs} ms`
          : typeof code === "string"
            ? code
            : "connection failed";
      throw new PortError("Unreachable", `hypervisor unreachable: ${redact(reason, secrets)}`);
    }
    if (res.status < 200 || res.status >= 300) throw mapStatus(res, secrets);
    try {
      return (JSON.parse(res.body) as { data?: unknown }).data ?? null;
    } catch {
      throw new PortError("Unreachable", "hypervisor returned an unreadable response");
    }
  };

  return {
    get: (path, query) => call("GET", path, query),
    post: (path, form) => call("POST", path, form),
    put: (path, form) => call("PUT", path, form),
    delete: (path, query) => call("DELETE", path, query),
  };
};

export const createPveClient = (opts: PveClientOptions): PveClient =>
  createRawPveClient(opts, { Authorization: `PVEAPIToken=${opts.tokenId}=${opts.tokenSecret}` }, [
    opts.tokenSecret,
  ]);
