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
}

export interface FakeDesiredState extends DesiredStatePort {
  /** Out of band: replaces everything the source declares. */
  setStacks(stacks: readonly FakeDeclaredStack[]): void;
  setIssues(issues: readonly DesiredStateIssue[]): void;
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
    setIssues(next) {
      issues = next;
    },
    setUnreachable(on) {
      unreachable = on;
    },
  };
};
