// Desired-state port (spec 056): where the estate's declarations are read, in neutral nouns. An
// adapter lists the stacks a source declares: host, stack and, per unit (a Compose service, a
// quadlet, a systemd unit), its name and image. Several sources can be configured at once; each has
// an id and a role: `declared` (what should run) or `on-host` (what is on the host's disk). The
// first adapter reads a repository directory through a layout manifest; others read the service
// catalog or serve the demo. Read only: no adapter writes to a host or a repository.
// Adapters throw only PortError, with codes Unreachable | NotFound | Forbidden | Invalid |
// Unsupported, and never put a credential in a message.

/** `declared`: what should run. `on-host`: what is on the host's disk. */
export type DesiredStateRole = "declared" | "on-host";

/**
 * A name a unit uses to get a secret (spec 057, R2): never a value. `via` says how it is declared.
 * `inlineValue` is true when an environment entry has a literal value in the file rather than an
 * interpolation; the value itself is dropped by the adapter.
 */
export interface DeclaredSecretRef {
  /** The environment key, the env_file path, the compose secret's name or the mount target. */
  readonly name: string;
  readonly via: "env" | "env-file" | "compose-secret" | "mount";
  readonly inlineValue: boolean;
  /** For a mount, the host-side path when it is one; null otherwise. */
  readonly from: string | null;
}

export interface DeclaredUnit {
  readonly name: string;
  /** The image reference as written (variables unresolved); null when the unit names none. */
  readonly image: string | null;
  /** The file the unit is declared in, relative to the source's root. */
  readonly file: string;
  /** 1-based line of the unit in that file; null when the adapter cannot say. */
  readonly line: number | null;
  /**
   * Names of secrets the unit references (spec 057); omitted when the adapter reads none or the
   * unit has none. Environment keys are listed whatever their name; a consumer filters them.
   */
  readonly secretRefs?: readonly DeclaredSecretRef[];
}

export interface DeclaredStack {
  readonly sourceId: string;
  /** The runtime host's name (the adapter applies its host-name map). */
  readonly host: string;
  readonly stack: string;
  /** Empty and meaningless when the source's `units` description is false. */
  readonly units: readonly DeclaredUnit[];
  /** The file the stack is declared in; null when the source has no files. */
  readonly file: string | null;
}

/** A declaration the adapter could not read; the rest of the source is still served. */
export interface DesiredStateIssue {
  /** The file that failed, relative to the source's root; null when it has none. */
  readonly file: string | null;
  /** What is wrong, with the line when the adapter knows it. */
  readonly message: string;
  /** Which stack the file would have declared, when its path says; null when it does not. */
  readonly host: string | null;
  readonly stack: string | null;
}

export interface DesiredStateDescription {
  /** The source's id from configuration. */
  readonly id: string;
  /** "iac-dir" | "catalog" | "fake" | later others. */
  readonly adapter: string;
  readonly role: DesiredStateRole;
  /** True when the source says which units a stack has and their images; false for a placement-only source. */
  readonly units: boolean;
}

export interface DesiredStateList {
  readonly stacks: DeclaredStack[];
  /** Files that did not parse; never guessed at. */
  readonly issues: DesiredStateIssue[];
}

/** One stack of a source: the runtime host and the stack name. */
export interface StackRef {
  readonly host: string;
  readonly stack: string;
}

/**
 * The revision a source declares for a stack (spec 058, R2): a git commit id when the source is a
 * checkout, else a SHA-256 over the stack's files. `history` says whether `files` can serve a
 * revision other than this one (git: yes; content hash: no).
 */
export interface StackRevision {
  readonly revision: string;
  readonly kind: "git" | "content-hash";
  readonly history: boolean;
}

/** One declared file of a stack at a revision: its path under the source's root and its text. */
export interface StackFile {
  readonly path: string;
  readonly content: string;
}

export interface DesiredStatePort {
  describe(): DesiredStateDescription;
  /**
   * Every stack the source declares. A file that cannot be read becomes an issue and the rest is
   * served; a source that cannot be read at all (a missing root) throws `Unreachable`.
   */
  list(): Promise<DesiredStateList>;
  /**
   * The revision the source declares for a stack now (spec 058). `NotFound` for a stack the source
   * does not declare; `Unsupported` for a source that holds no files (a placement-only source).
   */
  revision(ref: StackRef): Promise<StackRevision>;
  /**
   * The stack's declared files at `revision`, sorted by path. Never contains a file the adapter
   * did not read as a declaration of the stack (no env files). `NotFound` for an unknown stack or
   * revision; `Unsupported` for a source that keeps no history when `revision` is not the current
   * one, and for a source that holds no files.
   */
  files(ref: StackRef, revision: string): Promise<readonly StackFile[]>;
}
