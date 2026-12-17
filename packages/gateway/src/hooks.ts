// The built-in hook adapters (spec 178 D3): `fake`, `header-inject` and `deny-args`. The `http`
// adapter does I/O and lives in its own package. A header value is read from the environment at
// the moment of a call, handed back for the upstream call and kept nowhere else.
import type { DenyArgsRule, HookFileEntry, HookStage } from "@infra-plane/contracts";
import type { UpstreamEnvReader } from "./client.js";
import type { GatewayHookPort, HookContext, HookResult } from "./ports/hook.js";

type Scope = { upstreams?: readonly string[] | undefined; bundles?: readonly string[] | undefined };
const scopeOf = (e: Scope): Scope => ({
  ...(e.upstreams ? { upstreams: e.upstreams } : {}),
  ...(e.bundles ? { bundles: e.bundles } : {}),
});

const isObject = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);

export interface FakeHookOptions extends Scope {
  readonly id: string;
  readonly stage: HookStage;
  /** Decides each call; default: continue. */
  readonly behave?: (ctx: HookContext) => HookResult | Promise<HookResult>;
}

/** A hook that does what the test says, and remembers what it was asked. */
export const createFakeHook = (
  opts: FakeHookOptions,
): GatewayHookPort & {
  readonly seen: HookContext[];
} => {
  const seen: HookContext[] = [];
  return {
    id: opts.id,
    adapter: "fake",
    stage: opts.stage,
    ...scopeOf(opts),
    seen,
    async run(ctx) {
      seen.push(ctx);
      return (await opts.behave?.(ctx)) ?? { action: "continue" };
    },
  };
};

export interface HeaderInjectHookOptions extends Scope {
  readonly id: string;
  readonly headers: readonly { name: string; valueRef: { kind: string; name: string } }[];
  readonly readEnv: UpstreamEnvReader;
}

/** Adds headers to the upstream call, each valued from an environment variable named in config. */
export const createHeaderInjectHook = (opts: HeaderInjectHookOptions): GatewayHookPort => ({
  id: opts.id,
  adapter: "header-inject",
  stage: "request",
  ...scopeOf(opts),
  async run() {
    const headers: Record<string, string> = {};
    for (const h of opts.headers) {
      const v = h.valueRef.kind === "env" ? opts.readEnv(h.valueRef.name) : undefined;
      // Fail closed, naming the variable only.
      if (v === undefined || v === "") {
        return { action: "refuse", message: `Header variable not set: ${h.valueRef.name}` };
      }
      headers[h.name] = v;
    }
    return { action: "continue", headers };
  },
});

export interface DenyArgsHookOptions extends Scope {
  readonly id: string;
  readonly rules: readonly DenyArgsRule[];
}

/** The value at an RFC 6901 pointer into `root`; undefined when the path does not exist. */
export const jsonPointerGet = (root: unknown, pointer: string): unknown => {
  if (pointer === "") return root;
  let cur: unknown = root;
  for (const raw of pointer.slice(1).split("/")) {
    const key = raw.replace(/~1/g, "/").replace(/~0/g, "~");
    if (Array.isArray(cur)) {
      const i = /^(0|[1-9][0-9]*)$/.test(key) ? Number(key) : -1;
      cur = i >= 0 ? cur[i] : undefined;
    } else if (isObject(cur) && Object.hasOwn(cur, key)) cur = cur[key];
    else return undefined;
  }
  return cur;
};

/** Refuses a call whose arguments match a rule: a JSON pointer into them and a regular expression. */
export const createDenyArgsHook = (opts: DenyArgsHookOptions): GatewayHookPort => {
  const compiled = opts.rules.map((r) => ({ pointer: r.pointer, re: new RegExp(r.pattern) }));
  return {
    id: opts.id,
    adapter: "deny-args",
    stage: "request",
    ...scopeOf(opts),
    async run(ctx) {
      const params = isObject(ctx.message.params) ? ctx.message.params : {};
      const args = params.arguments ?? {};
      for (const [i, rule] of compiled.entries()) {
        const v = jsonPointerGet(args, rule.pointer);
        if (v === undefined) continue;
        let text: string;
        try {
          text = typeof v === "string" ? v : JSON.stringify(v);
        } catch {
          continue;
        }
        if (rule.re.test(text)) {
          // The rule's position and pointer, never the value it matched.
          return {
            action: "refuse",
            code: "deny-args",
            message: `The arguments were refused by rule ${i + 1} (${rule.pointer || "/"}).`,
          };
        }
      }
      return { action: "continue" };
    },
  };
};

/** Builds the in-package adapters from the file's entries; `http` entries are built by the app. */
export const createBuiltInHooks = (
  entries: readonly HookFileEntry[],
  readEnv: UpstreamEnvReader,
): GatewayHookPort[] => {
  const out: GatewayHookPort[] = [];
  for (const e of entries) {
    if (e.adapter === "fake") {
      out.push(
        createFakeHook({
          id: e.id,
          stage: e.stage,
          ...scopeOf(e),
          behave: () =>
            e.action === "refuse"
              ? { action: "refuse", message: e.message ?? "Refused by a fake hook." }
              : { action: "continue" },
        }),
      );
    } else if (e.adapter === "header-inject") {
      out.push(createHeaderInjectHook({ id: e.id, headers: e.headers, readEnv, ...scopeOf(e) }));
    } else if (e.adapter === "deny-args") {
      out.push(createDenyArgsHook({ id: e.id, rules: e.rules, ...scopeOf(e) }));
    }
  }
  return out;
};
