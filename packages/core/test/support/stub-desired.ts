// In-test DesiredStatePort stub: mutable declarations, scriptable failures and a read counter.
// Core tests cannot import an adapter package, so the drift tests run against this.

import type {
  DeclaredStack,
  DesiredStateIssue,
  DesiredStatePort,
  DesiredStateRole,
} from "../../src/ports/desired-state.js";
import { PortError } from "../../src/ports/errors.js";

export interface StubDesired extends DesiredStatePort {
  stacks: DeclaredStack[];
  issues: DesiredStateIssue[];
  /** When set, `list` throws Unreachable with this message. */
  fail: string | null;
  reads: number;
}

export const declared = (
  sourceId: string,
  host: string,
  stack: string,
  units: readonly (readonly [string, string | null])[] = [],
): DeclaredStack => ({
  sourceId,
  host,
  stack,
  units: units.map(([name, image], i) => ({
    name,
    image,
    file: `${stack}/compose.yaml`,
    line: i + 2,
  })),
  file: `${stack}/compose.yaml`,
});

export const createStubDesired = (
  id: string,
  stacks: DeclaredStack[] = [],
  over: { role?: DesiredStateRole; units?: boolean; adapter?: string } = {},
): StubDesired => {
  const s: StubDesired = {
    stacks,
    issues: [],
    fail: null,
    reads: 0,
    describe: () => ({
      id,
      adapter: over.adapter ?? "stub",
      role: over.role ?? "declared",
      units: over.units ?? true,
    }),
    list: async () => {
      s.reads += 1;
      if (s.fail !== null) throw new PortError("Unreachable", s.fail);
      return { stacks: [...s.stacks], issues: [...s.issues] };
    },
  };
  return s;
};
