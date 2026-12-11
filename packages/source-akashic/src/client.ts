// Shared Akashic MCP client (ADR-0015, ADR-0028): one transport and one tool-call path for every
// adapter that talks to Akashic (the context source and the service catalog). Streamable HTTP with
// a static bearer token that is never logged or returned. Every failure leaves as a PortError,
// except a tool that answered with an error result, which is a `ToolFailure` the caller maps.
import { PortError } from "@infra-plane/core";
import {
  Client,
  SdkHttpError,
  StreamableHTTPClientTransport,
  type Transport,
  UnauthorizedError,
} from "@modelcontextprotocol/client";

export interface AkashicClientOptions {
  /** MCP endpoint, for example `https://akashic.example.internal/mcp`. Unused when `transport` is set. */
  readonly url?: string;
  /** Static bearer token. Never logged or returned. */
  readonly token?: string | undefined;
  /** Test seam: builds the transport instead of Streamable HTTP. */
  readonly transport?: () => Transport;
  readonly clock?: () => number;
}

/** The tool answered with an error result. */
export class ToolFailure extends Error {}

/**
 * An HTTP 401 or 403 from the Akashic endpoint, as the MCP client reports it: a static token
 * provider has no re-auth hook, so a 401 surfaces as `UnauthorizedError` (no retry loop) and a 403
 * as an `SdkHttpError` carrying the status. Null when the failure is anything else.
 */
const refusedStatus = (err: unknown): 401 | 403 | null => {
  if (err instanceof UnauthorizedError) return 401;
  if (err instanceof SdkHttpError && (err.status === 401 || err.status === 403)) return err.status;
  return null;
};

const refused = (status: 401 | 403, cause: unknown) =>
  new PortError("Forbidden", `akashic refused the token (status ${status})`, { cause });

export interface AkashicClient {
  /** Calls a tool inside the deadline; returns the decoded JSON payload. */
  call(name: string, args: Record<string, unknown>, deadline: Date): Promise<unknown>;
}

export const createAkashicClient = (options: AkashicClientOptions): AkashicClient => {
  const clock = options.clock ?? Date.now;
  let client: Client | null = null;
  let connecting: Promise<Client> | null = null;

  const makeTransport = (): Transport => {
    if (options.transport) return options.transport();
    if (!options.url) throw new PortError("Invalid", "akashic source has no URL");
    const token = options.token;
    return new StreamableHTTPClientTransport(new URL(options.url), {
      ...(token ? { authProvider: { token: async () => token } } : {}),
    });
  };

  const connect = (): Promise<Client> => {
    if (client) return Promise.resolve(client);
    connecting ??= (async () => {
      const c = new Client({ name: "infra-plane", version: "0.0.0" });
      try {
        await c.connect(makeTransport());
      } catch (err) {
        const status = refusedStatus(err);
        if (status !== null) throw refused(status, err);
        throw new PortError("Unreachable", "akashic is unreachable", { cause: err });
      }
      c.onclose = () => {
        if (client === c) client = null;
      };
      client = c;
      return c;
    })().finally(() => {
      connecting = null;
    });
    return connecting;
  };

  /** Calls a tool inside the deadline; returns the decoded JSON payload. */
  const call = async (name: string, args: Record<string, unknown>, deadline: Date) => {
    const ms = deadline.getTime() - clock();
    if (ms <= 0) throw new PortError("Unreachable", "akashic call passed its deadline");
    const signal = AbortSignal.timeout(ms);
    // `connect` carries no signal of its own, so race it against the deadline.
    const aborted = new Promise<never>((_, reject) => {
      signal.addEventListener(
        "abort",
        () => reject(new PortError("Unreachable", "akashic call passed its deadline")),
        { once: true },
      );
    });
    aborted.catch(() => undefined);
    try {
      const c = await Promise.race([connect(), aborted]);
      const res = await Promise.race([
        c.callTool({ name, arguments: args }, { signal, timeout: ms }),
        aborted,
      ]);
      const text = (res.content as { type: string; text?: string }[] | undefined)
        ?.filter((b) => b.type === "text" && typeof b.text === "string")
        .map((b) => b.text)
        .join("\n");
      if (res.isError) throw new ToolFailure(text ?? "tool error");
      if (res.structuredContent !== undefined) return res.structuredContent as unknown;
      if (!text) throw new PortError("Invalid", `akashic ${name} returned no content`);
      try {
        return JSON.parse(text) as unknown;
      } catch (err) {
        throw new PortError("Invalid", `akashic ${name} returned malformed JSON`, { cause: err });
      }
    } catch (err) {
      if (err instanceof PortError || err instanceof ToolFailure) throw err;
      if (signal.aborted) throw new PortError("Unreachable", "akashic call passed its deadline");
      const status = refusedStatus(err);
      if (status !== null) throw refused(status, err);
      throw new PortError("Unreachable", `akashic ${name} failed`, { cause: err });
    }
  };

  return { call };
};
