// In-test HostActionsPort stub (spec 063): scriptable per entity, records every call. Core tests
// cannot import an adapter package, so the host.patch family runs against this.
import type { HostPatchResult } from "@infra-plane/contracts";
import {
  type HostActionsPort,
  HostActionsError,
  type HostErrorWord,
  type HostPatchScope,
} from "../../src/ports/host-actions.js";

export interface StubPatchCall {
  readonly entity: string;
  readonly scope: HostPatchScope;
  readonly deadline: Date;
}

export interface StubHostActions extends HostActionsPort {
  readonly calls: StubPatchCall[];
  /** What a patch of the entity answers: a result, or an error word. Default: a clean success. */
  readonly script: Map<string, HostPatchResult | HostErrorWord>;
  /** Called after a successful answer, so a test can change what the facts stub reports. */
  onPatched?: (entity: string, scope: HostPatchScope, result: HostPatchResult) => void;
}

export const patchResultOf = (over: Partial<HostPatchResult> = {}): HostPatchResult => ({
  outcome: "succeeded",
  scope: "security",
  packageManager: "apt",
  exitStatus: 0,
  changed: [{ name: "openssl", from: "3.0.2-1", to: "3.0.2-2" }],
  changedCount: 1,
  rebootRequired: false,
  output: ["3 upgraded, 0 newly installed"],
  ...over,
});

export const createStubHostActions = (entities: readonly string[]): StubHostActions => {
  const calls: StubPatchCall[] = [];
  const script = new Map<string, HostPatchResult | HostErrorWord>();
  const stub: StubHostActions = {
    kind: "stub",
    calls,
    script,
    capabilities: () => ({ actions: ["patch"], scopes: ["all", "security"] }),
    targets: () => entities.map((entity) => ({ entity })),
    async patch(target, request, deadline) {
      calls.push({ entity: target.entity, scope: request.scope, deadline });
      const what = script.get(target.entity) ?? patchResultOf({ scope: request.scope });
      if (typeof what === "string") throw new HostActionsError(what, `stub: ${what}`);
      stub.onPatched?.(target.entity, request.scope, what);
      return structuredClone(what);
    },
  };
  return stub;
};
