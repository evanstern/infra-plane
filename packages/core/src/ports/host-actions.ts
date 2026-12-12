// Host-actions port (ADR-0042, spec 063): the writes infra-plane may make on a host, in neutral
// nouns. ADR-0029 says the host-facts port can never run anything but its fixed read-only
// collector, so writes get a port of their own. The port has one operation, `patch`, and no other:
// it can never run an arbitrary command. Adapters throw only HostActionsError, with one of the five
// words, and never put a credential, a key or a host string in a message.
import type {
  HostErrorWord,
  HostPatchedPackage,
  HostPatchResult,
  HostPatchScope,
} from "@infra-plane/contracts";
import type { HostTarget } from "./host-facts.js";

export {
  HOST_PATCH_SCOPES,
  MAX_PATCH_LINE_LENGTH,
  MAX_PATCH_OUTPUT_LINES,
} from "@infra-plane/contracts";
export type { HostErrorWord, HostPatchedPackage, HostPatchResult, HostPatchScope, HostTarget };

/** The actions a host-actions adapter can support. Today only `patch`. */
export type HostActionKind = "patch";

export interface HostActionsCapabilities {
  readonly actions: readonly HostActionKind[];
  readonly scopes: readonly HostPatchScope[];
}

export interface PatchRequest {
  readonly scope: HostPatchScope;
}

export class HostActionsError extends Error {
  readonly word: HostErrorWord;

  constructor(word: HostErrorWord, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = `HostActionsError(${word})`;
    this.word = word;
  }
}

export const isHostActionsError = (err: unknown, word?: HostErrorWord): err is HostActionsError =>
  err instanceof HostActionsError && (word === undefined || err.word === word);

export interface HostActionsPort {
  /** "ssh" | "fake" | later others. */
  readonly kind: string;
  /** What the adapter can do. */
  capabilities(): HostActionsCapabilities;
  /** The hosts it can act on, each placed on an inventory entity (`vm:<vmid>` or `node:<name>`). */
  targets(): readonly HostTarget[];
  /** Re-reads the targets from a live source (spec 064); absent for a fixed list. */
  refresh?(): Promise<void>;
  /**
   * Runs the patch on one target and returns what it did. A package manager that fails is a
   * result (`outcome: "failed"`), not an error. A `deadline` already past throws `timeout`.
   * Throws HostActionsError for every other failure.
   */
  patch(target: HostTarget, request: PatchRequest, deadline: Date): Promise<HostPatchResult>;
}
