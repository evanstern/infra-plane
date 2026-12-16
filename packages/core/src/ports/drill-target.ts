// Restore-drill port (ADR-0040, spec 049): throwaway targets that a backup is restored into and
// checked in. The port owns those targets and nothing else. Every operation that takes a target
// refuses one outside the adapter's pool (PortError Forbidden), and `teardown` also refuses a
// target that does not carry the drill marker. Adapters throw PortError, never a client string
// that could hold a credential.
/**
 * The kinds of backup an adapter can restore: a hypervisor VM backup, or (spec 082) an archive
 * file of the archive backup source.
 */
export type DrillSourceKind = "hypervisor-vm" | "archive";

/**
 * The kinds of check an adapter can run in a restored target. `unpack` (spec 082) is the first
 * check of an archive drill: the archive arrived intact and unpacked safely.
 */
export type DrillCheckKind = "boot" | "agent" | "file" | "command" | "http" | "database" | "unpack";

/** The kinds that run a command in the guest and so need the `exec` capability (spec 067, ADR-0046). */
export const DRILL_EXEC_CHECK_KINDS = ["command", "http", "database"] as const;
export type DrillExecCheckKind = (typeof DRILL_EXEC_CHECK_KINDS)[number];

/** The check kinds of a VM drill. An archive drill's are `unpack`, `file` and `command`. */
export const DRILL_CHECK_KINDS: readonly DrillCheckKind[] = [
  "boot",
  "agent",
  "file",
  ...DRILL_EXEC_CHECK_KINDS,
];

/** The options every check that runs in the guest shares (spec 067 D2, D4, D5, D6). */
export interface DrillExecCommon {
  /** Default true. A failed advisory check is listed in the proof and does not fail it. */
  readonly required?: boolean;
  /** How long a failing check is retried, in seconds. Default 120. */
  readonly retrySec?: number;
  /** The limit of one attempt, in seconds. Default 30. */
  readonly timeoutSec?: number;
  /** A local user in the guest the command runs as. Default: the guest agent's own user. */
  readonly runAs?: string;
  /**
   * A secret reference: the value is read from the infra-plane process environment at apply time
   * and never stored in a plan, a result or a log. Database checks only.
   */
  readonly secret?: { readonly env: string };
}

/** One check to run. A file check reads a path in the guest and may compare a SHA-256. */
export type DrillCheck =
  | { readonly kind: "boot" }
  | { readonly kind: "unpack" }
  | { readonly kind: "agent" }
  | { readonly kind: "file"; readonly path: string; readonly sha256?: string }
  | (DrillExecCommon & {
      readonly kind: "command";
      /** The program and its arguments; never a shell string. */
      readonly argv: readonly string[];
      /** Default 0. */
      readonly exitCode?: number;
      /** A regular expression the standard output must match. */
      readonly stdoutMatches?: string;
    })
  | (Omit<DrillExecCommon, "secret" | "runAs"> & {
      readonly kind: "http";
      /** A URL on the guest itself: localhost, 127.0.0.1 or [::1]. */
      readonly url: string;
      /** Default 200. */
      readonly status?: number;
      readonly bodyMatches?: string;
    })
  | (DrillExecCommon & {
      readonly kind: "database";
      /** A key of the driver registry: postgres, mysql or sqlite. */
      readonly engine: string;
      /** The database name; for sqlite the file path. */
      readonly database?: string;
      /** The database login name, when it is not the local user's. */
      readonly user?: string;
      readonly query: string;
      /** Default 1, unless `valueMatches` is set. */
      readonly rowsAtLeast?: number;
      /** A regular expression the first cell of the first row must match. */
      readonly valueMatches?: string;
    });

export interface DrillCheckResult {
  readonly check: DrillCheck;
  /** `not-run` means an earlier check made this one impossible (for example no guest agent). */
  readonly status: "passed" | "failed" | "not-run";
  /** A short human line. It never holds file content or a credential. */
  readonly detail: string;
  /**
   * At most 1 KB of the check's output, redacted (spec 067 D7). A database check keeps only the
   * row count and the first cell. Never a credential.
   */
  readonly evidence?: string;
}

/** One command to run in the guest through the guest agent (spec 067 D1). */
export interface DrillExecRequest {
  /** Program and arguments; the adapter must not join them into a shell string. */
  readonly argv: readonly string[];
  /** A local user to run as; absent means the guest agent's own user. */
  readonly runAs?: string;
  /**
   * Environment variables for this one command. May hold a credential: an adapter passes it to
   * the guest only for this command, and never writes it into argv, a log or an error.
   */
  readonly env: Readonly<Record<string, string>>;
  /** The attempt's limit. */
  readonly timeoutSec: number;
}

/** What one command did. A command that fails is a result, not an error. */
export type DrillExecResult =
  | {
      readonly kind: "exited";
      readonly exitCode: number;
      readonly stdout: string;
      readonly stderr: string;
    }
  /** The program does not exist in the guest. */
  | { readonly kind: "not-found" }
  | { readonly kind: "timeout" }
  /** The guest agent did not answer. */
  | { readonly kind: "no-agent" };

export type DrillExecFn = (req: DrillExecRequest) => Promise<DrillExecResult>;

/** The resolved secrets of one probe, by the environment variable name a check references. */
export type DrillSecrets = Readonly<Record<string, string>>;

/** The backup to restore, as the hypervisor lists it. */
export interface DrillVmBackup {
  readonly kind: "hypervisor-vm";
  /** The hypervisor's volume id. */
  readonly id: string;
  readonly vmid: number;
  readonly node: string;
  readonly storage: string;
}

/** An archive file of the archive backup source (spec 082). */
export interface DrillArchiveBackup {
  readonly kind: "archive";
  /** `<service>/<file>`, the archive source's backup id. */
  readonly id: string;
  readonly service: string;
  /** The file name: letters, digits and `._+-` only. */
  readonly file: string;
  readonly sizeBytes: number;
  /** The checksum sidecar's SHA-256, lower-case hex. */
  readonly sha256: string;
}

export type DrillBackup = DrillVmBackup | DrillArchiveBackup;

/**
 * Reads the archive folder the backup source reads (spec 082). The gate asks `describe` at plan
 * time and again before apply (drift); the SSH adapter streams `open` to the drill host.
 */
export interface DrillArchiveStore {
  /** Size and sidecar SHA-256 of an archive; null when the file or a well-formed sidecar is gone. */
  describe(
    service: string,
    file: string,
  ): Promise<{ readonly sizeBytes: number; readonly sha256: string } | null>;
  /** The archive's bytes, in order. Never writes. */
  open(service: string, file: string): AsyncIterable<Uint8Array>;
}

/** Where an archive adapter runs a drill: the host entity and the base folder on it. */
export interface DrillArchiveLocation {
  readonly host: string;
  readonly base: string;
}

/** A drill adapter for archives: it also says where it runs, for the plan preview. */
export interface DrillArchivePort extends DrillTargetPort {
  location(): DrillArchiveLocation;
}

export interface DrillPrepareOptions {
  /** The plan the drill belongs to; written into the target as part of the drill marker. */
  readonly planId: string;
  /**
   * The target id the plan reserved at plan time (spec 140). When given, the adapter uses exactly
   * this id and refuses with `Conflict` when it is taken; absent: it picks the first free one.
   */
  readonly targetId?: string;
}

/** A throwaway target: an id inside the adapter's pool and a label for the proof. */
export interface DrillTarget {
  readonly id: string;
  readonly label: string;
}

export interface DrillCapabilities {
  readonly sources: readonly DrillSourceKind[];
  readonly checks: readonly DrillCheckKind[];
  /**
   * True when the adapter can run a command in the guest and read its exit code and output
   * (spec 067). The `command`, `http` and `database` checks need it.
   */
  readonly exec: boolean;
}

export interface DrillTargetPort {
  /** "proxmox" | "fake" | later others. */
  readonly kind: string;
  capabilities(): DrillCapabilities;
  /**
   * Restores one backup into a new throwaway target: isolated (network down), marked, not started.
   * Throws `Conflict` when the pool has no free id, `NotFound` when the backup is gone and
   * `Invalid` for a source kind the adapter cannot restore.
   */
  prepare(backup: DrillBackup, opts: DrillPrepareOptions): Promise<DrillTarget>;
  /** Starts the target. Refuses a target that is not isolated. */
  start(target: DrillTarget): Promise<void>;
  /**
   * Runs the checks and returns one result per check, in order. A check that fails is a result,
   * not an error. A check the deadline cuts short is `failed`; one an earlier failure makes
   * impossible is `not-run`. `secrets` holds the values the checks' `secret.env` references name,
   * resolved by the caller at apply time; an adapter uses them only in the environment of one
   * command and never stores or returns them.
   */
  probe(
    target: DrillTarget,
    checks: readonly DrillCheck[],
    deadline: Date,
    secrets?: DrillSecrets,
  ): Promise<DrillCheckResult[]>;
  /** Stops the target hard and destroys it with its disks. A target already gone is not an error. */
  teardown(target: DrillTarget): Promise<void>;
  /** The throwaway targets the adapter finds in its pool that carry the drill marker. */
  listLeftovers(): Promise<DrillTarget[]>;
  /**
   * True when the pool has a free id, so `prepare` would not refuse with `Conflict`. A read: it
   * changes nothing. The write gate asks it at plan time (spec 049: "no free drill VM id").
   */
  hasFreeId(): Promise<boolean>;
  /**
   * The id a drill started now would use (spec 140): the first free id of the pool, or null when
   * none is free. A read. Absent on an adapter whose ids are chosen at apply time.
   */
  freeId?(): Promise<string | null>;
  /** True when `id` is in the pool and free now (spec 140). A read; absent with `freeId`. */
  isIdFree?(id: string): Promise<boolean>;
}

/** The tag every throwaway target carries; the marker's machine-readable half. */
export const DRILL_MARKER_TAG = "infra-plane-drill";

/** The marker's description, naming the plan. */
export const drillMarkerDescription = (planId: string): string =>
  `infra-plane restore drill, plan ${planId}. Throwaway: safe to delete.`;
