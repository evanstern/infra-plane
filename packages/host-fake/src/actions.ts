// Fake host-actions adapter (ADR-0042): deterministic patching for tests and the demo. It never
// touches a host. A patch changes what the fake host-facts adapter reports for the same host, so a
// re-collect shows the change: the packages in scope leave the pending list, and the reboot flag is
// set when the host's fixture says a patch needs one. A target may be made to fail with a word.
import {
  type HostActionsCapabilities,
  HostActionsError,
  type HostActionsPort,
  type HostErrorWord,
  type HostPatchResult,
  type HostPatchScope,
  type HostTarget,
  type PatchRequest,
} from "@infra-plane/core";
import type { FakeHostFacts } from "./fake.js";

/** How a fake host reacts to a patch. */
export type FakePatchBehaviour =
  /** The package manager succeeds. */
  | "clean"
  /** It succeeds and the new packages need a reboot. */
  | "reboot"
  /** The package manager fails; nothing changes. */
  | "fails";

export interface FakeHostActionsOptions {
  /** The fake facts the patch changes; its targets are the targets of this port. */
  readonly facts: FakeHostFacts;
  /** What each entity does. Default: "clean". */
  readonly behaviours?: Readonly<Record<string, FakePatchBehaviour>>;
  readonly clock?: () => Date;
}

export interface FakeHostActions extends HostActionsPort {
  /** Makes every patch of the target fail with the word; null restores it. */
  setError(entity: string, word: HostErrorWord | null): void;
  /** Changes how the target reacts to a patch. */
  setBehaviour(entity: string, behaviour: FakePatchBehaviour): void;
}

const CAPABILITIES: HostActionsCapabilities = {
  actions: ["patch"],
  scopes: ["all", "security"],
};

/** A made-up previous version for a package the fake patches, so a result shows from and to. */
const previousVersion = (version: string): string => `${version}~prev`;

export const createFakeHostActions = (opts: FakeHostActionsOptions): FakeHostActions => {
  const clock = opts.clock ?? (() => new Date());
  const behaviours = new Map(Object.entries(opts.behaviours ?? {}));
  const errors = new Map<string, HostErrorWord>();
  const scopes = new Set<HostPatchScope>(CAPABILITIES.scopes);

  return {
    kind: "fake",
    capabilities: () => CAPABILITIES,
    targets: () => opts.facts.targets().map((t) => ({ entity: t.entity })),
    setError(entity, word) {
      if (word === null) errors.delete(entity);
      else errors.set(entity, word);
    },
    setBehaviour(entity, behaviour) {
      behaviours.set(entity, behaviour);
    },
    async patch(
      target: HostTarget,
      request: PatchRequest,
      deadline: Date,
    ): Promise<HostPatchResult> {
      if (deadline.getTime() <= clock().getTime()) {
        throw new HostActionsError("timeout", "the patch did not finish before its deadline");
      }
      if (!scopes.has(request.scope)) {
        throw new HostActionsError("unsupported", "the scope is not one this adapter knows");
      }
      const seed = opts.facts.seedOf(target.entity);
      if (!seed) throw new HostActionsError("unsupported", "the target is not configured");
      const word = errors.get(target.entity);
      if (word) throw new HostActionsError(word, `fake host set to fail: ${word}`);

      const packageManager = seed.packageManager === "dnf" ? "dnf" : "apt";
      const behaviour = behaviours.get(target.entity) ?? "clean";
      if (behaviour === "fails") {
        return {
          outcome: "failed",
          scope: request.scope,
          packageManager,
          exitStatus: 100,
          changed: [],
          changedCount: 0,
          rebootRequired: seed.reboot?.required ?? false,
          output: [
            "Reading package lists...",
            "E: Sub-process /usr/bin/dpkg returned an error code (1)",
          ],
        };
      }

      const updates = seed.updates;
      const inScope = (updates?.items ?? []).filter((i) => request.scope === "all" || i.security);
      const changed = inScope.map((i) => ({
        name: i.name,
        from: previousVersion(i.version),
        to: i.version,
      }));
      const rebootNow = behaviour === "reboot" && changed.length > 0;
      if (updates) {
        const left = updates.items.filter((i) => !inScope.includes(i));
        const cleared = request.scope === "all" ? updates.pending : updates.security;
        opts.facts.setFacts({
          ...seed,
          updates: {
            pending: Math.max(0, updates.pending - cleared),
            security: 0,
            items: left,
            truncated: updates.truncated,
          },
          reboot: rebootNow ? { required: true, reason: "new kernel" } : seed.reboot,
        });
      }
      return {
        outcome: "succeeded",
        scope: request.scope,
        packageManager,
        exitStatus: 0,
        changed,
        changedCount: changed.length,
        rebootRequired: rebootNow || (seed.reboot?.required ?? false),
        output: [
          "Reading package lists...",
          `${changed.length} upgraded, 0 newly installed, 0 to remove.`,
        ],
      };
    },
  };
};
