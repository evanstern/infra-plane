// Gateway hook port (spec 178 D3, ADR-0127 decision 6): lets an operator change or refuse a message
// without touching the relay. Two stages: `request` (before policy and the upstream call) and
// `response` (after the upstream answers, before the guard screens the result). Hooks run in the
// configured order and the first refusal stops the chain. A hook can only narrow what policy
// allows: a replaced request is decided by Cedar again, and a replaced response still passes the
// guard. Only `tools/call` runs through hooks.
import type { HookStage } from "@infra-plane/contracts";
import type { JsonRpcMessage } from "./mcp-upstream.js";

export interface HookContext {
  readonly stage: HookStage;
  /** The request (stage `request`) or the upstream's reply (stage `response`). */
  readonly message: JsonRpcMessage;
  /** The request that was sent upstream; set at stage `response`. */
  readonly request?: JsonRpcMessage;
  readonly upstream: string;
  /** The bundle the call came through, when it did. */
  readonly bundle?: string;
}

export type HookResult =
  | {
      readonly action: "continue";
      /** Headers added to the upstream call (stage `request` only); values are never logged. */
      readonly headers?: Readonly<Record<string, string>>;
    }
  | { readonly action: "replace"; readonly message: JsonRpcMessage }
  | { readonly action: "refuse"; readonly code?: string; readonly message: string };

export interface GatewayHookPort {
  readonly id: string;
  readonly adapter: string;
  readonly stage: HookStage;
  /** Run only for these upstreams / bundles; absent: every one. */
  readonly upstreams?: readonly string[] | undefined;
  readonly bundles?: readonly string[] | undefined;
  /** Never mutates `ctx`. A throw counts as a refusal. */
  run(ctx: HookContext): Promise<HookResult>;
}

/** True when the hook applies to a call to `upstream`, through `bundle` or not. */
export const hookApplies = (
  hook: Pick<GatewayHookPort, "upstreams" | "bundles">,
  upstream: string,
  bundle: string | undefined,
): boolean =>
  (hook.upstreams === undefined || hook.upstreams.includes(upstream)) &&
  (hook.bundles === undefined || (bundle !== undefined && hook.bundles.includes(bundle)));
