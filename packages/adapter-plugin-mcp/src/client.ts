// MCP client for an adapter plugin (spec 126 D4), after source-mcp's: one lazily opened Streamable
// HTTP connection, a static bearer token that is never logged or returned, a deadline on every call.
// Replies are validated against the plugin protocol contract; a failure leaves as a PortError whose
// message names the plugin and the tool (and for an off-schema reply the field), never a payload.
import {
  PLUGIN_LIMITS,
  PLUGIN_PORT_ERROR_CODES,
  PLUGIN_PROTOCOL_VERSION,
  PLUGIN_REQUIRED_TOOLS,
  PLUGIN_TOOLS,
  type PluginDescribe,
  type PluginPort,
  type PluginPortEntry,
  type PluginToolName,
  pluginErrorSchema,
} from "@infra-plane/contracts";
import { PortError, redactSecrets } from "@infra-plane/core";
import {
  Client,
  SdkHttpError,
  StreamableHTTPClientTransport,
  type Transport,
  UnauthorizedError,
} from "@modelcontextprotocol/client";
import { z } from "zod";

export const DEFAULT_PLUGIN_DEADLINE_MS = 10_000;
const MAX_MESSAGE_CHARS = 300;

export interface PluginClientOptions {
  /** The plugin's name from the realm manifest, for messages. */
  readonly plugin: string;
  /** MCP endpoint, for example `https://plugin.example.internal/mcp`. Unused with `transport`. */
  readonly url?: string | undefined;
  /** Static bearer token. Never logged or returned. */
  readonly token?: string | undefined;
  /** Own bound on one call in ms; the caller's deadline still applies when it is sooner. */
  readonly deadlineMs?: number | undefined;
  /** A reply over this many bytes is refused. Default 1 MiB. */
  readonly maxReplyBytes?: number | undefined;
  /** Test seam: builds the transport instead of Streamable HTTP. */
  readonly transport?: (() => Transport) | undefined;
  readonly clock?: (() => number) | undefined;
}

export interface PluginClient {
  readonly plugin: string;
  /** Redacts plugin-supplied text, and strips the token from it. */
  scrub(text: string): string;
  /**
   * Describes the plugin once (cached) and checks the protocol version, that the port is offered
   * and that its required tools exist. Throws Unsupported naming the plugin and the port.
   */
  port<P extends PluginPort>(
    port: P,
    deadline: Date,
  ): Promise<Extract<PluginPortEntry, { port: P }>>;
  /** The cached describe, fetching it when needed. */
  describe(deadline: Date): Promise<PluginDescribe>;
  /** Calls a tool and returns its reply parsed against the contract (wire form). */
  call<T extends PluginToolName>(
    tool: T,
    args: z.input<(typeof PLUGIN_TOOLS)[T]["input"]>,
    deadline: Date,
  ): Promise<z.output<(typeof PLUGIN_TOOLS)[T]["output"]>>;
}

const refusedStatus = (err: unknown): 401 | 403 | null => {
  if (err instanceof UnauthorizedError) return 401;
  if (err instanceof SdkHttpError && (err.status === 401 || err.status === 403)) return err.status;
  return null;
};

/** The first issue of a failed parse as a dotted path, never its value. */
export const fieldPath = (error: z.ZodError): string => {
  const path = error.issues[0]?.path.map(String).join(".");
  return path ? path : "(root)";
};

export const createPluginClient = (options: PluginClientOptions): PluginClient => {
  const { plugin, token } = options;
  const clock = options.clock ?? Date.now;
  const callMs = options.deadlineMs ?? DEFAULT_PLUGIN_DEADLINE_MS;
  const maxBytes = options.maxReplyBytes ?? PLUGIN_LIMITS.replyBytes;
  let client: Client | null = null;
  let connecting: Promise<Client> | null = null;
  let described: PluginDescribe | null = null;
  let toolNames: Set<string> | null = null;
  let oversized = false;

  const scrub = (text: string): string => {
    let t = redactSecrets(text);
    if (token) t = t.split(token).join("[redacted]");
    t = t.replace(/\s+/g, " ").trim();
    return t.length > MAX_MESSAGE_CHARS ? `${t.slice(0, MAX_MESSAGE_CHARS)}…` : t;
  };

  /** Streams the reply body through a byte counter that fails the read past the cap. */
  const cappedFetch = async (input: string | URL, init?: RequestInit): Promise<Response> => {
    const res = await fetch(input, init);
    const length = Number(res.headers.get("content-length") ?? 0);
    if (length > maxBytes) {
      oversized = true;
      void res.body?.cancel().catch(() => undefined);
      throw new Error("reply over the size cap");
    }
    if (!res.body) return res;
    let seen = 0;
    const counted = res.body.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          seen += chunk.byteLength;
          if (seen > maxBytes) {
            oversized = true;
            controller.error(new Error("reply over the size cap"));
            return;
          }
          controller.enqueue(chunk);
        },
      }),
    );
    return new Response(counted, {
      status: res.status,
      statusText: res.statusText,
      headers: res.headers,
    });
  };

  const makeTransport = (): Transport => {
    if (options.transport) return options.transport();
    if (!options.url) throw new PortError("Invalid", `plugin ${plugin} has no URL`);
    return new StreamableHTTPClientTransport(new URL(options.url), {
      fetch: cappedFetch as never,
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
        if (err instanceof PortError) throw err;
        const status = refusedStatus(err);
        if (status !== null)
          throw new PortError(
            "Forbidden",
            `plugin ${plugin} refused the token (status ${status})`,
            {
              cause: err,
            },
          );
        throw new PortError("Unreachable", `plugin ${plugin} is unreachable`, { cause: err });
      }
      c.onclose = () => {
        if (client === c) {
          client = null;
          toolNames = null;
        }
      };
      client = c;
      return c;
    })().finally(() => {
      connecting = null;
    });
    return connecting;
  };

  /** Runs `fn` with a connected client inside the call's bound; maps every failure to a PortError. */
  const within = async <T>(
    what: string,
    deadline: Date,
    fn: (c: Client, signal: AbortSignal, ms: number) => Promise<T>,
  ): Promise<T> => {
    const ms = Math.min(deadline.getTime() - clock(), callMs);
    if (ms <= 0) throw new PortError("Unreachable", `plugin ${plugin} ${what} passed its deadline`);
    const signal = AbortSignal.timeout(ms);
    const aborted = new Promise<never>((_, reject) => {
      signal.addEventListener(
        "abort",
        () => reject(new PortError("Unreachable", `plugin ${plugin} ${what} timed out`)),
        { once: true },
      );
    });
    aborted.catch(() => undefined);
    oversized = false;
    try {
      const c = await Promise.race([connect(), aborted]);
      return await Promise.race([fn(c, signal, ms), aborted]);
    } catch (err) {
      if (err instanceof PortError) throw err;
      if (oversized)
        throw new PortError(
          "Invalid",
          `plugin ${plugin} ${what} reply is over the ${maxBytes} byte cap`,
        );
      if (signal.aborted) throw new PortError("Unreachable", `plugin ${plugin} ${what} timed out`);
      const status = refusedStatus(err);
      if (status !== null)
        throw new PortError("Forbidden", `plugin ${plugin} refused the token (status ${status})`, {
          cause: err,
        });
      throw new PortError("Unreachable", `plugin ${plugin} ${what} failed`, { cause: err });
    }
  };

  const callRaw = <T extends PluginToolName>(
    tool: T,
    args: unknown,
    deadline: Date,
  ): Promise<z.output<(typeof PLUGIN_TOOLS)[T]["output"]>> =>
    within(tool, deadline, async (c, signal, ms) => {
      const res = await c.callTool(
        { name: tool, arguments: args as Record<string, unknown> },
        { signal, timeout: ms },
      );
      const size = Buffer.byteLength(JSON.stringify(res.structuredContent ?? null));
      if (size > maxBytes)
        throw new PortError(
          "Invalid",
          `plugin ${plugin} ${tool} reply is over the ${maxBytes} byte cap`,
        );
      if (res.isError) {
        const e = pluginErrorSchema.safeParse(res.structuredContent);
        const port = PLUGIN_TOOLS[tool].port;
        if (!e.success)
          throw new PortError(
            "Invalid",
            `plugin ${plugin} ${tool} error result is off the contract at ${fieldPath(e.error)}`,
          );
        const allowed = port ? PLUGIN_PORT_ERROR_CODES[port] : null;
        if (allowed && !allowed.includes(e.data.code))
          throw new PortError(
            "Invalid",
            `plugin ${plugin} ${tool} signalled ${e.data.code}, which port ${port} does not use`,
          );
        throw new PortError(e.data.code, `plugin ${plugin} ${tool}: ${scrub(e.data.message)}`);
      }
      if (tool === "plugin.describe") {
        // A plugin of another protocol version may describe itself differently: judge the version first.
        const version = z.looseObject({ protocol: z.number() }).safeParse(res.structuredContent);
        if (version.success && version.data.protocol !== PLUGIN_PROTOCOL_VERSION)
          throw new PortError(
            "Unsupported",
            `plugin ${plugin} speaks protocol ${version.data.protocol}, not ${PLUGIN_PROTOCOL_VERSION}`,
          );
      }
      const parsed = PLUGIN_TOOLS[tool].output.safeParse(res.structuredContent);
      if (!parsed.success)
        throw new PortError(
          "Invalid",
          `plugin ${plugin} ${tool} reply is off schema at ${fieldPath(parsed.error)}`,
        );
      return parsed.data as z.output<(typeof PLUGIN_TOOLS)[T]["output"]>;
    });

  let tools: (deadline: Date) => Promise<Set<string>>;

  const describe: PluginClient["describe"] = async (deadline) => {
    if (described) return described;
    if (!(await tools(deadline)).has("plugin.describe"))
      throw new PortError("Unsupported", `plugin ${plugin} lacks tool plugin.describe`);
    const d = await callRaw("plugin.describe", {}, deadline);
    described = d;
    return d;
  };

  tools = (deadline) => {
    if (toolNames) return Promise.resolve(toolNames);
    return within("tools/list", deadline, async (c, signal, ms) => {
      const names = new Set<string>();
      let cursor: string | undefined;
      for (let page = 0; page < 10; page++) {
        const res = await c.listTools(cursor ? { cursor } : {}, { signal, timeout: ms });
        for (const t of res.tools) names.add(t.name);
        cursor = res.nextCursor;
        if (!cursor) break;
      }
      toolNames = names;
      return names;
    });
  };

  const port: PluginClient["port"] = async (name, deadline) => {
    const d = await describe(deadline);
    const entry = d.ports.find((p) => p.port === name);
    if (!entry) throw new PortError("Unsupported", `plugin ${plugin} does not offer port ${name}`);
    const have = await tools(deadline);
    const need: PluginToolName[] = [...PLUGIN_REQUIRED_TOOLS[name]];
    if (entry.port === "logs" && entry.capabilities.nativeQuery) need.push("logs.native");
    if (entry.port === "metrics" && entry.capabilities.containers) need.push("metrics.containers");
    for (const tool of need) {
      if (!have.has(tool))
        throw new PortError("Unsupported", `plugin ${plugin} lacks tool ${tool} of port ${name}`);
    }
    return entry as never;
  };

  return { plugin, scrub, port, describe, call: callRaw as PluginClient["call"] };
};
