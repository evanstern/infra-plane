// The `image-update-check` ring and the `image-update` records (spec 075 FR-004). The store has no
// delete, so a read lives in a ring of IMAGE_CHECK_RETENTION slots (run N over slot N % 60, by
// compare-and-set), as the drift checks do. A check holds names, tags and one-word errors only: no
// credential, no note text. An `image-update` record is one per finding id; it keeps the finding
// as last seen (notes cut and redacted), the model's summary, the bump pull request the operator
// opened, and when the finding left the Inbox.
import type {
  ImageProposal,
  ImageSummary,
  ImageUpdateCheckView,
  ImageUpdateFinding,
} from "@infra-plane/contracts";
import type { Actor } from "../../domain/audit.js";
import { isPortError } from "../../ports/errors.js";
import type { RecordStorePort, StoredRecord } from "../../ports/record-store.js";

export const IMAGE_CHECK_RETENTION = 60;

export interface ImageCheckRecord extends StoredRecord {
  readonly seq: number;
  readonly check: Omit<ImageUpdateCheckView, "id">;
}

export const imageCheckIdOf = (seq: number): string => `image-check:${seq}`;

const viewOf = (r: ImageCheckRecord): ImageUpdateCheckView => ({
  id: imageCheckIdOf(r.seq),
  ...r.check,
});

export interface ImageCheckStore {
  recent(limit?: number): Promise<ImageUpdateCheckView[]>;
  append(check: Omit<ImageUpdateCheckView, "id">): Promise<ImageUpdateCheckView>;
}

export const createImageCheckStore = (store: RecordStorePort): ImageCheckStore => {
  const all = async (): Promise<ImageCheckRecord[]> => {
    const res = await store.query<ImageCheckRecord>(
      "image-update-check",
      {},
      { limit: IMAGE_CHECK_RETENTION + 10 },
    );
    return res.items.sort((a, b) => b.seq - a.seq).slice(0, IMAGE_CHECK_RETENTION);
  };
  return {
    async recent(limit = IMAGE_CHECK_RETENTION) {
      return (await all()).slice(0, limit).map(viewOf);
    },
    async append(check) {
      for (let attempt = 0; attempt < 5; attempt++) {
        const seq = ((await all())[0]?.seq ?? 0) + 1;
        const id = `image-check:slot:${seq % IMAGE_CHECK_RETENTION}`;
        const existing = await store.get<ImageCheckRecord>("image-update-check", id);
        const next: ImageCheckRecord = {
          id,
          version: existing ? existing.version + 1 : 1,
          createdAt: new Date(check.at),
          seq,
          check,
        };
        try {
          if (existing) await store.compareAndSet("image-update-check", id, existing.version, next);
          else await store.put("image-update-check", next);
          return viewOf(next);
        } catch (e) {
          if (isPortError(e, "VersionConflict") || isPortError(e, "Exists")) continue;
          throw e;
        }
      }
      throw new Error("could not write the image-update-check record");
    },
  };
};

/** The pull request the operator opened from a finding. */
export interface BumpRecord {
  readonly proposal: ImageProposal;
  readonly branch: string;
  readonly at: string;
  /** Whoever confirmed the card. */
  readonly actor: Actor;
}

export interface ImageUpdateRecord extends StoredRecord {
  /** Queried on: the finding is in the Inbox now. */
  readonly open: boolean;
  /** The finding as last read; its `proposal` is the one a source reported. */
  readonly finding: ImageUpdateFinding;
  /** Sources whose last successful read reported it, or whose last good read did. */
  readonly seenBy: readonly string[];
  /** Sources that reported it and failed on the latest read: the finding is kept, marked stale. */
  readonly staleSources: readonly string[];
  readonly summary: ImageSummary | null;
  readonly bump: BumpRecord | null;
  readonly resolvedAt: string | null;
}

export const NOTES_STORED_MAX = 12_000;
