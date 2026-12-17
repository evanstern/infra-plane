// `ToolGatewayPort` over HTTP (spec 171 D7, D8): how the app reaches a gateway running in another
// container. It posts JSON to the gateway's two internal routes with the shared service token as a
// bearer. Everything outside is injected (`fetch`, the timeout), so tests need no network. A
// connection failure, a timeout, a 5xx or an answer that is not the contracts shape is
// `gateway.unavailable`; the token is sent and never logged, stored or put in an error message.
import {
  type ExtCallOutcome,
  type ExtCallRequest,
  type ExtCatalog,
  extCallOutcomeSchema,
  extCatalogSchema,
} from "@infra-plane/contracts";
import { ToolGatewayError, type ToolGatewayPort } from "@infra-plane/core";

export const CATALOG_PATH = "/gateway/internal/ext/catalog";
export const CALL_PATH = "/gateway/internal/ext/call";
export const DEFAULT_GATEWAY_TIMEOUT_MS = 10_000;

export interface HttpToolGatewayOptions {
  /** The gateway's address, without a trailing path (for example `http://gateway.example.internal:8080`). */
  readonly baseUrl: string;
  /** The service token; sent as `Authorization: Bearer <token>`. */
  readonly token: string;
  /** How long to wait for an answer. Default 10 s. */
  readonly timeoutMs?: number;
  /** Injected for tests. Default: the global `fetch`. */
  readonly fetch?: typeof fetch;
}

export interface HttpToolGateway extends ToolGatewayPort {
  /** Resolves when the gateway answers `/healthz`; throws `ToolGatewayError` otherwise. */
  probe(): Promise<void>;
}

const UNAVAILABLE = "The tool gateway can't be reached right now.";

export const createHttpToolGateway = (options: HttpToolGatewayOptions): HttpToolGateway => {
  const base = options.baseUrl.replace(/\/+$/, "");
  const timeoutMs = options.timeoutMs ?? DEFAULT_GATEWAY_TIMEOUT_MS;
  const doFetch = options.fetch ?? fetch;

  /** One request; any failure is the one unavailable error, with no URL or token in it. */
  const send = async (path: string, init: { method: string; body?: unknown }): Promise<unknown> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await doFetch(`${base}${path}`, {
        method: init.method,
        headers: {
          authorization: `Bearer ${options.token}`,
          ...(init.body === undefined ? {} : { "content-type": "application/json" }),
          accept: "application/json",
        },
        ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
        signal: controller.signal,
      });
      if (!res.ok) throw new ToolGatewayError(UNAVAILABLE);
      return await res.json();
    } catch (err) {
      if (err instanceof ToolGatewayError) throw err;
      throw new ToolGatewayError(UNAVAILABLE, { cause: err });
    } finally {
      clearTimeout(timer);
    }
  };

  return {
    async extCatalog(): Promise<ExtCatalog> {
      const parsed = extCatalogSchema.safeParse(
        await send(CATALOG_PATH, { method: "POST", body: {} }),
      );
      if (!parsed.success) throw new ToolGatewayError(UNAVAILABLE);
      return parsed.data;
    },

    async callExt(request: ExtCallRequest): Promise<ExtCallOutcome> {
      // An unreachable gateway is an outcome, so the apply fails with the code and nothing is
      // retried as a write (spec 171 D8).
      const unavailable: ExtCallOutcome = {
        ok: false,
        code: "gateway.unavailable",
        message: UNAVAILABLE,
      };
      let raw: unknown;
      try {
        raw = await send(CALL_PATH, { method: "POST", body: request });
      } catch {
        return unavailable;
      }
      const parsed = extCallOutcomeSchema.safeParse(raw);
      return parsed.success ? parsed.data : unavailable;
    },

    async probe(): Promise<void> {
      await send("/healthz", { method: "GET" });
    },
  };
};
