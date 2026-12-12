// In-memory desired-state source (spec 056): serves the contract suite, the tests of the layers
// above and the demo. Its control methods change what it declares out of band, like a commit to the
// repository would.
import {
  type DeclaredSecretRef,
  type DeclaredStack,
  type DesiredStateDescription,
  type DesiredStateIssue,
  type DesiredStateList,
  type DesiredStatePort,
  type DesiredStateRole,
  PortError,
  type StackFile,
  type StackRef,
  type StackRevision,
} from "@infra-plane/core";

export interface FakeDeclaredStack {
  readonly host: string;
  readonly stack: string;
  readonly units?: readonly {
    readonly name: string;
    readonly image?: string | null;
    /** Names of secrets the unit references (spec 057); never values. */
    readonly secretRefs?: readonly DeclaredSecretRef[];
  }[];
}

/** One revision of a stack's declared files (spec 058). */
export interface FakeRevision {
  readonly revision: string;
  readonly files: readonly StackFile[];
}

export interface FakeDesiredStateSeed {
  /** The source id from configuration. */
  readonly id: string;
  /** Default `declared`. */
  readonly role?: DesiredStateRole;
  /** Whether the source says which units a stack has. Default true. */
  readonly units?: boolean;
  readonly stacks: readonly FakeDeclaredStack[];
  /** Files that did not parse; served beside the stacks. */
  readonly issues?: readonly DesiredStateIssue[];
  /**
   * Revisions by `host/stack`, oldest first; the last is the current one (spec 058). A declared
   * stack with none is served as Unsupported, like a source that holds no files.
   */
  readonly revisions?: Readonly<Record<string, readonly FakeRevision[]>>;
  /** Whether old revisions can be served. Default true. */
  readonly history?: boolean;
}

export interface FakeDesiredState extends DesiredStatePort {
  /** Out of band: replaces everything the source declares. */
  setStacks(stacks: readonly FakeDeclaredStack[]): void;
  setIssues(issues: readonly DesiredStateIssue[]): void;
  /** Out of band: a new commit. Appends a revision to a stack and makes it current. */
  commit(ref: StackRef, revision: FakeRevision): void;
  /** While on, `list` throws Unreachable. */
  setUnreachable(on: boolean): void;
}

export const createFakeDesiredState = (seed: FakeDesiredStateSeed): FakeDesiredState => {
  const id = seed.id;
  const role = seed.role ?? "declared";
  const units = seed.units ?? true;
  let stacks: readonly FakeDeclaredStack[] = seed.stacks;
  let issues: readonly DesiredStateIssue[] = seed.issues ?? [];
  let unreachable = false;
  const history = seed.history ?? true;
  const revisions = new Map<string, FakeRevision[]>(
    Object.entries(seed.revisions ?? {}).map(([k, v]) => [k, [...v]]),
  );
  const declaredKey = (ref: StackRef): string | null => {
    const key = `${ref.host}/${ref.stack}`;
    return stacks.some((s) => `${s.host}/${s.stack}` === key) ? key : null;
  };
  const revisionsOf = (ref: StackRef): FakeRevision[] => {
    if (unreachable)
      throw new PortError("Unreachable", `desired-state source ${id} cannot be read`);
    const key = declaredKey(ref);
    if (key === null) throw new PortError("NotFound", `${ref.host}/${ref.stack} is not declared`);
    const list = revisions.get(key);
    if (!list?.length) throw new PortError("Unsupported", `${id} holds no files for ${key}`);
    return list;
  };

  const view = (s: FakeDeclaredStack): DeclaredStack => {
    const file = `${s.stack}/compose.yaml`;
    return {
      sourceId: id,
      host: s.host,
      stack: s.stack,
      units: units
        ? (s.units ?? []).map((u) => ({
            name: u.name,
            image: u.image ?? null,
            file,
            line: null,
            ...(u.secretRefs && u.secretRefs.length > 0 ? { secretRefs: u.secretRefs } : {}),
          }))
        : [],
      file,
    };
  };

  return {
    describe(): DesiredStateDescription {
      return { id, adapter: "fake", role, units };
    },
    async list(): Promise<DesiredStateList> {
      if (unreachable)
        throw new PortError("Unreachable", `desired-state source ${id} cannot be read`);
      return { stacks: stacks.map(view), issues: issues.map((i) => ({ ...i })) };
    },
    setStacks(next) {
      stacks = next;
    },
    async revision(ref): Promise<StackRevision> {
      const list = revisionsOf(ref);
      return { revision: list[list.length - 1]?.revision ?? "", kind: "git", history };
    },
    async files(ref, revision): Promise<readonly StackFile[]> {
      const list = revisionsOf(ref);
      const hit = list.find((r) => r.revision === revision);
      if (!hit) {
        if (!history) throw new PortError("Unsupported", `${id} keeps no history`);
        throw new PortError("NotFound", `no revision ${revision}`);
      }
      if (!history && hit !== list[list.length - 1]) {
        throw new PortError("Unsupported", `${id} keeps no history`);
      }
      return [...hit.files].sort((a, b) => a.path.localeCompare(b.path));
    },
    commit(ref, revision) {
      const key = `${ref.host}/${ref.stack}`;
      revisions.set(key, [...(revisions.get(key) ?? []), revision]);
    },
    setIssues(next) {
      issues = next;
    },
    setUnreachable(on) {
      unreachable = on;
    },
  };
};
