// The `http` hook adapter (spec 178 D3): POSTs the message to an operator's webhook and takes its
// answer: `{ "action": "continue" }`, `{ "action": "replace", "message": {...} }` or
// `{ "action": "refuse", "message": "..." }`; an empty 2xx body is `continue`. A timeout, a
// non-2xx answer or a reply that is not one of those counts as `continue` or `refuse` by
// `failMode` (default `refuse`). Header values (a webhook secret) are read from the environment at
// the moment of a call and appear in no error or log line; neither does the message body.
import type { GatewayHookPort, HookResult, JsonRpcMessage } from "@infra-plane/gateway";

/** The file's `http` hook entry, as the config parsed it (spec 178 D3). */
export interface HttpHookEntry {
  readonly id: string;
  readonly stage: "request" | "response";
  readonly upstreams?: readonly string[] | undefined;
  readonly bundles?: readonly string[] | undefined;
  readonly url: string;
  readonly timeoutMs: number;
  readonly failMode: "refuse" | "continue";
  readonly headers?:
    | readonly { name: string; valueRef: { kind: string; name: string } }[]
    | undefined;
}

export interface HttpHookOptions {
  readonly fetch?: typeof fetch;
  /** Reads a header's variable by name. Default: process.env. */
  readonly readEnv?: (name: string) => string | undefined;
}

/** The largest answer read (characters of text). */
export const MAX_HOOK_REPLY_CHARS = 4 * 1024 * 1024;

const isObject = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);

export const createHttpHook = (
  entry: HttpHookEntry,
  opts: HttpHookOptions = {},
): GatewayHookPort => {
  const doFetch = opts.fetch ?? fetch;
  const readEnv = opts.readEnv ?? ((n: string) => process.env[n]);
  const failed = (): HookResult =>
    entry.failMode === "continue"
      ? { action: "continue" }
      : { action: "refuse", code: "hook-unavailable", message: "The hook did not answer." };

  return {
    id: entry.id,
    adapter: "http",
    stage: entry.stage,
    ...(entry.upstreams ? { upstreams: entry.upstreams } : {}),
    ...(entry.bundles ? { bundles: entry.bundles } : {}),
    async run(ctx) {
      const headers: Record<string, string> = { "content-type": "application/json" };
      for (const h of entry.headers ?? []) {
        const v = h.valueRef.kind === "env" ? readEnv(h.valueRef.name) : undefined;
        if (v === undefined || v === "") return failed();
        headers[h.name] = v;
      }
      let res: Response;
      try {
        res = await doFetch(entry.url, {
          method: "POST",
          headers,
          body: JSON.stringify({
            stage: ctx.stage,
            upstream: ctx.upstream,
            ...(ctx.bundle === undefined ? {} : { bundle: ctx.bundle }),
            message: ctx.message,
            ...(ctx.request === undefined ? {} : { request: ctx.request }),
          }),
          signal: AbortSignal.timeout(entry.timeoutMs),
        });
      } catch {
        return failed();
      }
      if (!res.ok) return failed();
      let text: string;
      try {
        text = await res.text();
      } catch {
        return failed();
      }
      if (text.trim() === "") return { action: "continue" };
      if (text.length > MAX_HOOK_REPLY_CHARS) return failed();
      let body: unknown;
      try {
        body = JSON.parse(text);
      } catch {
        return failed();
      }
      if (!isObject(body)) return failed();
      if (body.action === "continue") return { action: "continue" };
      if (body.action === "refuse") {
        return {
          action: "refuse",
          ...(typeof body.code === "string" ? { code: body.code.slice(0, 64) } : {}),
          message:
            typeof body.message === "string" ? body.message.slice(0, 200) : "Refused by a hook.",
        };
      }
      if (body.action === "replace" && isObject(body.message)) {
        return { action: "replace", message: body.message as unknown as JsonRpcMessage };
      }
      return failed();
    },
  };
};
