// Mount-probe port (ADR-0032, spec 060): the client side of shared storage. Only a client host sees
// whether its own mount still answers. Reads a host's mounts and, when the adapter declares the
// capability, remounts one. Remount is the feature's only write and it runs only through the gate
// (ADR-0009). Adapters throw only PortError with codes Unreachable | Forbidden | Invalid |
// Unsupported, and never put a credential in a message.

export type MountState = "ok" | "stale" | "missing" | "read-only" | "unreachable";

export interface MountProbeCapabilities {
  /** `remount` is served; otherwise it throws Unsupported. */
  readonly remount: boolean;
}

/** A mount point the caller wants checked, and the mode it is declared with. */
export interface MountRequest {
  /** An absolute path, `^/[A-Za-z0-9._/-]+$`. */
  readonly mountPoint: string;
  readonly mode: "rw" | "ro";
}

export interface ProbedMount {
  readonly mountPoint: string;
  /** The mount's source (for example `nas.example.internal:/volume1/media`), or null. */
  readonly source: string | null;
  readonly fstype: string | null;
  readonly state: MountState;
  readonly latencyMs: number | null;
  readonly at: Date;
}

/** The only mount points an adapter may put on a command line (research R4). */
const SAFE_MOUNT_POINT = /^\/[A-Za-z0-9._/-]+$/;

/** True for an absolute path of safe characters with no `..` segment. */
export const isSafeMountPoint = (mountPoint: string): boolean =>
  SAFE_MOUNT_POINT.test(mountPoint) && !mountPoint.split("/").includes("..");

export interface MountProbePort {
  /** The probe name from configuration. */
  readonly name: string;
  /** "ssh" | "fake" | later others. */
  readonly kind: string;
  capabilities(): MountProbeCapabilities;
  /**
   * One result per requested mount, in request order. A host the probe cannot reach yields
   * `unreachable` for every requested mount; it does not throw. A `deadline` already past throws
   * Unreachable.
   */
  probe(host: string, mounts: readonly MountRequest[], deadline: Date): Promise<ProbedMount[]>;
  /** Only when `capabilities().remount`; otherwise throws Unsupported. */
  remount(host: string, mountPoint: string, deadline: Date): Promise<void>;
}
