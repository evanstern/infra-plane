// MCP client for a search/fetch server (spec 071 D1): one lazily opened connection over
// Streamable HTTP with a static bearer token that is never logged or returned. Every failure
// leaves as a PortError, except a tool that answered with an error result, which is a
// `ToolFailure` the caller maps.
import { PortError } from "@infra-plane/core";
import {
  Client,
  SdkHttpError,
  StreamableHTTPClientTransport,
  type Transport,
  UnauthorizedError,
} from "@modelcontextprotocol/client";

export interface McpClientOptions {
  /** Source name, for messages. */
  readonly label: string;
  /** MCP endpoint, for example `https://notes.example.internal/mcp`. Unused when `transport` is set. */
  readonly url?: string;
  /** Static bearer token. Never logged or returned. */
  readonly token?: string | undefined;
  /** Test seam: builds the transport instead of Streamable HTTP. */
  readonly transport?: () => Transport;
  readonly clock?: () => number;
}

/** The tool answered with an error result. */
export class ToolFailure extends Error {}

const refusedStatus = (err: unknown): 401 | 403 | null => {
  if (err instanceof UnauthorizedError) return 401;
  if (err instanceof SdkHttpError && (err.status === 401 || err.status === 403)) return err.status;
  return null;
};

export interface McpClient {
  /** Calls a tool inside the deadline; returns the reply's text, or throws. */
  callText(name: string, args: Record<string, unknown>, deadline: Date): Promise<string>;
}

export const createMcpClient = (options: McpClientOptions): McpClient => {
  const { label } = options;
  const clock = options.clock ?? Date.now;
  let client: Client | null = null;
  let connecting: Promise<Client> | null = null;

  const makeTransport = (): Transport => {
    if (options.transport) return options.transport();
    if (!options.url) throw new PortError("Invalid", `${label} source has no URL`);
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
        if (status !== null) {
          throw new PortError("Forbidden", `${label} refused the token (status ${status})`, {
            cause: err,
          });
        }
        throw new PortError("Unreachable", `${label} is unreachable`, { cause: err });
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

  const callText: McpClient["callText"] = async (name, args, deadline) => {
    const ms = deadline.getTime() - clock();
    if (ms <= 0) throw new PortError("Unreachable", `${label} call passed its deadline`);
    const signal = AbortSignal.timeout(ms);
    // `connect` carries no signal of its own, so race it against the deadline.
    const aborted = new Promise<never>((_, reject) => {
      signal.addEventListener(
        "abort",
        () => reject(new PortError("Unreachable", `${label} call passed its deadline`)),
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
      if (!text) throw new PortError("Invalid", `${label} ${name} returned no text`);
      return text;
    } catch (err) {
      if (err instanceof PortError || err instanceof ToolFailure) throw err;
      if (signal.aborted) {
        throw new PortError("Unreachable", `${label} call passed its deadline`);
      }
      const status = refusedStatus(err);
      if (status !== null) {
        throw new PortError("Forbidden", `${label} refused the token (status ${status})`, {
          cause: err,
        });
      }
      throw new PortError("Unreachable", `${label} ${name} failed`, { cause: err });
    }
  };

  return { callText };
};
