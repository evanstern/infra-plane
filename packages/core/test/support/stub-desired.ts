// In-test DesiredStatePort stub: mutable declarations, scriptable failures and a read counter.
// Core tests cannot import an adapter package, so the drift tests run against this.

import type {
  DeclaredStack,
  DesiredStateIssue,
  DesiredStatePort,
  DesiredStateRole,
  StackFile,
  StackRef,
  StackRevision,
} from "../../src/ports/desired-state.js";
import { PortError } from "../../src/ports/errors.js";

export interface StubDesired extends DesiredStatePort {
  stacks: DeclaredStack[];
  issues: DesiredStateIssue[];
  /** When set, `list` throws Unreachable with this message. */
  fail: string | null;
  reads: number;
  /**
   * Revisions by `host/stack`, oldest first (spec 058). The last is current. A stack with none is
   * served as Unsupported, like a placement-only source.
   */
  revisions: Record<string, { revision: string; files: StackFile[] }[]>;
  /** Whether old revisions can be served; default true. */
  history: boolean;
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
    revisions: {},
    history: true,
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
    revision: async (ref: StackRef): Promise<StackRevision> => {
      if (s.fail !== null) throw new PortError("Unreachable", s.fail);
      const list = s.revisions[`${ref.host}/${ref.stack}`];
      const last = list?.[list.length - 1];
      if (!last) throw new PortError("Unsupported", "the stub holds no files for this stack");
      return { revision: last.revision, kind: "git", history: s.history };
    },
    files: async (ref: StackRef, revision: string): Promise<readonly StackFile[]> => {
      if (s.fail !== null) throw new PortError("Unreachable", s.fail);
      const list = s.revisions[`${ref.host}/${ref.stack}`];
      if (!list?.length)
        throw new PortError("Unsupported", "the stub holds no files for this stack");
      const hit = list.find((r) => r.revision === revision);
      if (!hit) throw new PortError("NotFound", `no revision ${revision}`);
      if (!s.history && hit !== list[list.length - 1]) {
        throw new PortError("Unsupported", "the stub keeps no history");
      }
      return hit.files;
    },
  };
  return s;
};
