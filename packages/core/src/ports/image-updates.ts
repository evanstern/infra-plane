// Image-updates port (ADR-0063, spec 075): one configured source of available image updates, in
// neutral nouns. An adapter lists findings: an image, its current and candidate tags, the update
// type, the declared lines that use it, release notes when it has them, and the pull request that
// already carries the update when it knows one. Read only. Adapters throw only PortError
// (Unreachable, Forbidden; a rate-limit reply is an `ImageRateLimitedError`) and never put a
// credential in a message. Release notes and pull request bodies are written by third parties: the
// port returns them as data, and callers never treat them as instructions.
import type {
  ImageNotChecked,
  ImageNotes,
  ImageProposal,
  ImageUpdateType,
  ImageUse,
} from "@infra-plane/contracts";
import { PortError } from "./errors.js";

// Adapters import only the core, so the neutral nouns they build findings from are re-exported.
export type {
  ImageNotChecked,
  ImageNotes,
  ImageProposal,
  ImageUpdateType,
  ImageUse,
} from "@infra-plane/contracts";

export interface ImageSourceDescription {
  /** The source's id from configuration. */
  readonly id: string;
  /** "renovate-pr" | "registry" | "fake" | later others. */
  readonly adapter: string;
  /** True when the source itself reports the pull request that carries each update. */
  readonly proposes: boolean;
}

/** One available update, before the service gives it an id, its sources and its times. */
export interface SourceFinding {
  /** The repository without a tag or digest. */
  readonly image: string;
  readonly current: string;
  readonly candidate: string;
  readonly updateType: ImageUpdateType;
  readonly uses: readonly ImageUse[];
  readonly notes: ImageNotes;
  readonly proposal: ImageProposal | null;
}

export interface ImageSourceResult {
  readonly findings: readonly SourceFinding[];
  /** Images the source could not check, each with a reason; the read went on. */
  readonly notChecked: readonly ImageNotChecked[];
  /** Tags or images that are not version-shaped and so were skipped. */
  readonly notComparable: number;
}

export interface ImageUpdateSourcePort {
  describe(): ImageSourceDescription;
  /**
   * Every available update this source knows. A past `deadline` throws `Unreachable`. A single
   * image that cannot be checked is reported in `notChecked`; the call throws only when the whole
   * read failed.
   */
  listFindings(deadline: Date): Promise<ImageSourceResult>;
}

/** The source answered with a rate-limit reply. A PortError of code Unreachable: the read failed. */
export class ImageRateLimitedError extends PortError {
  /** Seconds until the limit resets, when the source says. */
  readonly retryAfterSec: number | null;

  constructor(message: string, retryAfterSec: number | null = null) {
    super("Unreachable", message);
    this.name = "ImageRateLimitedError";
    this.retryAfterSec = retryAfterSec;
  }
}

export const isImageRateLimited = (err: unknown): err is ImageRateLimitedError =>
  err instanceof ImageRateLimitedError;

/** The one word shown next to a failed source. */
export const imageErrorWordOf = (err: unknown): string => {
  if (isImageRateLimited(err)) return "rate-limited";
  if (err instanceof PortError) {
    if (err.code === "Forbidden") return "forbidden";
    if (err.code === "Unreachable") return "unreachable";
    if (err.code === "NotFound") return "not-found";
  }
  return "error";
};
