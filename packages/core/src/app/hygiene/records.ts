// The `host-facts` record store (spec 048 D4). One record per target per run. The store has no
// delete, so retention is a ring: a target owns RETENTION slots, and a run writes its record over
// the oldest one (compare-and-set). Storage per target is bounded by construction, and reads see
// exactly the latest RETENTION collections.
import { type HostErrorWord, type HostFacts, HYGIENE_RETENTION } from "@infra-plane/contracts";
import { isPortError } from "../../ports/errors.js";
import type { RecordStorePort, StoredRecord } from "../../ports/record-store.js";

export interface HostFactsRecord extends StoredRecord {
  readonly entity: string;
  /** Collection number for this entity, counting from 1; the slot is `seq % RETENTION`. */
  readonly seq: number;
  /** ISO time of the attempt. */
  readonly at: string;
  /** The word for a failed collection; null when it worked. */
  readonly error: HostErrorWord | null;
  /** The facts of a good collection; null for a failed one. */
  readonly facts: HostFacts | null;
}

export interface HostFactsStore {
  /** The latest collections of the entity, newest first, at most RETENTION. */
  recent(entity: string): Promise<HostFactsRecord[]>;
  /** Writes the next collection of the entity, replacing the oldest when the ring is full. */
  append(
    entity: string,
    outcome: {
      readonly at: Date;
      readonly error: HostErrorWord | null;
      readonly facts: HostFacts | null;
    },
  ): Promise<HostFactsRecord>;
}

export const createHostFactsStore = (store: RecordStorePort): HostFactsStore => {
  const recent = async (entity: string): Promise<HostFactsRecord[]> => {
    const res = await store.query<HostFactsRecord>(
      "host-facts",
      { where: { entity } },
      { limit: HYGIENE_RETENTION + 10 },
    );
    return res.items.sort((a, b) => b.seq - a.seq).slice(0, HYGIENE_RETENTION);
  };
  return {
    recent,
    async append(entity, outcome) {
      const latest = (await recent(entity))[0];
      const seq = (latest?.seq ?? 0) + 1;
      const id = `host-facts:${entity}:${seq % HYGIENE_RETENTION}`;
      const existing = await store.get<HostFactsRecord>("host-facts", id);
      const next: HostFactsRecord = {
        id,
        version: existing ? existing.version + 1 : 1,
        createdAt: outcome.at,
        entity,
        seq,
        at: outcome.at.toISOString(),
        error: outcome.error,
        facts: outcome.facts,
      };
      try {
        if (existing) await store.compareAndSet("host-facts", id, existing.version, next);
        else await store.put("host-facts", next);
      } catch (err) {
        if (isPortError(err, "Exists") || isPortError(err, "VersionConflict")) {
          throw new Error(`host-facts ${entity}: another collection wrote at the same time`);
        }
        throw err;
      }
      return next;
    },
  };
};
