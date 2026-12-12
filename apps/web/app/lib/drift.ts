// The web side of desired vs actual (spec 056): one sentence per finding, whether the report has
// an On host column, and the address a drifted stack opens. Pure: no React, no fetching.
import type { DriftFinding, StackDrift } from "@infra-plane/contracts";
import { stackAddress } from "~/lib/runtime";

/** One sentence for a finding, naming the unit and both sides (the same words as the Inbox item). */
export function driftSentence(f: DriftFinding): string {
  const u = f.unit ?? "this stack";
  switch (f.kind) {
    case "undeclared":
      return "Running here and declared nowhere";
    case "not-running":
      return "Declared, but nothing of it is running";
    case "image-differs":
      return `${u}: declared ${f.declared}, running ${f.actual}`;
    case "unit-missing":
      return `${u}: declared${f.declared ? ` (${f.declared})` : ""} but not running`;
    case "unit-extra":
      return `${u}: running ${f.actual}, not declared`;
    case "host-differs":
      return `Declared on ${f.declared}, running on ${f.actual}`;
    case "on-host-differs":
      return f.unit === null
        ? f.actual === null
          ? "Declared, but not on the host's disk"
          : "On the host's disk, but not declared"
        : `${u}: declared ${f.declared ?? "nowhere"}, on the host's disk ${f.actual ?? "nowhere"}`;
    case "conflicting-declarations":
      return `Sources disagree: ${f.declared} versus ${f.actual}`;
    case "unresolved-variable":
      return `${u}: declared ${f.declared} holds an unresolved variable, so the images are compared by their text; running ${f.actual}`;
  }
}

/** The On host column shows only when some stack has an on-host source behind it. */
export function hasOnHost(stacks: readonly Pick<StackDrift, "onHost">[]): boolean {
  return stacks.some((s) => s.onHost !== null);
}

/** Where a drifted stack opens: its Changes tab, which holds the declared vs running section. */
export function stackDriftAddress(host: string, stack: string): string {
  return `${stackAddress(host, stack)}/changes`;
}
