// Status notes (spec 133, ADR-0126): the short line an operator writes on a service to say why it
// is slow or down, shown on the household status page. One record per service, edited in place;
// the store has no delete, so a clear is a tombstone. A note may carry an expiry, after which the
// household page stops showing it (the record stays for the operator to see and renew). Writes
// are operator only; the surface audits each one as a change.
import {
  type StatusNoteInput,
  type StatusNoteView,
  statusNoteInputSchema,
} from "@infra-plane/contracts";
import { type Actor, actorKeyOf } from "../../domain/audit.js";
import { GateError } from "../../domain/plan.js";
import { isPortError } from "../../ports/errors.js";
import type { RecordStorePort, StoredRecord } from "../../ports/record-store.js";
import type { CatalogService } from "../catalog.js";

/** The stored form. `cleared` marks a removed note (the store cannot delete). */
export interface StatusNoteRecord extends StoredRecord {
  /** The catalog service name; also the record id. */
  readonly service: string;
  readonly text: string;
  readonly expiresAt: string | null;
  readonly setBy: string;
  readonly setAt: string;
  readonly cleared: boolean;
}

type NoteBody = Pick<
  StatusNoteRecord,
  "service" | "text" | "expiresAt" | "setBy" | "setAt" | "cleared"
>;

export interface StatusNoteService {
  /** The note on a service, expired or not; null when there is none (or it was cleared). */
  get(service: string): Promise<StatusNoteView | null>;
  /** The note when it has not expired; null otherwise. What the household page reads. */
  active(service: string): Promise<StatusNoteView | null>;
  /** Operator only. Sets or replaces the note. Throws `not-operator`, `household.note_invalid`, `catalog.not_found`. */
  set(actor: Actor, service: string, input: StatusNoteInput): Promise<StatusNoteView>;
  /** Operator only. Clears the note; returns the one that was there, or null. */
  clear(actor: Actor, service: string): Promise<StatusNoteView | null>;
}

export interface StatusNoteServiceOptions {
  readonly store: RecordStorePort;
  readonly clock: () => Date;
  /** When present, a note can be set only on a service the catalog holds. */
  readonly catalog?: Pick<CatalogService, "get">;
}

const invalid = (why: string): GateError =>
  new GateError("household.note_invalid", `invalid status note: ${why}`);

export const createStatusNoteService = (opts: StatusNoteServiceOptions): StatusNoteService => {
  const { store, clock } = opts;

  const viewOf = (r: StatusNoteRecord): StatusNoteView => ({
    service: r.service,
    text: r.text,
    expiresAt: r.expiresAt,
    setBy: r.setBy,
    setAt: r.setAt,
    expired: r.expiresAt !== null && Date.parse(r.expiresAt) <= clock().getTime(),
  });

  const load = async (service: string): Promise<StatusNoteRecord | null> => {
    const rec = await store.get<StatusNoteRecord>("status-note", service);
    return rec && rec.cleared !== true ? rec : null;
  };

  const guardOperator = (actor: Actor): void => {
    if (actor.kind !== "operator") {
      throw new GateError("not-operator", "only an operator can change a status note");
    }
  };

  /** Compare-and-set with one retry: two operators writing at once both land, last one wins. */
  const write = async (
    service: string,
    next: (cur: StatusNoteRecord | null) => NoteBody,
  ): Promise<StatusNoteRecord> => {
    for (let attempt = 0; ; attempt++) {
      const cur = await store.get<StatusNoteRecord>("status-note", service);
      const body = next(cur && cur.cleared !== true ? cur : null);
      const rec: StatusNoteRecord = {
        ...body,
        id: service,
        version: (cur?.version ?? 0) + 1,
        createdAt: cur?.createdAt ?? clock(),
      };
      try {
        if (cur) await store.compareAndSet("status-note", service, cur.version, rec);
        else await store.put("status-note", rec);
        return rec;
      } catch (err) {
        if (attempt >= 1 || !isPortError(err)) throw err;
        if (err.code !== "VersionConflict" && err.code !== "Exists") throw err;
      }
    }
  };

  return {
    async get(service) {
      const rec = await load(service);
      return rec ? viewOf(rec) : null;
    },

    async active(service) {
      const rec = await load(service);
      if (!rec) return null;
      const view = viewOf(rec);
      return view.expired ? null : view;
    },

    async set(actor, service, input) {
      guardOperator(actor);
      const parsed = statusNoteInputSchema.safeParse(input);
      if (!parsed.success) {
        const paths = [...new Set(parsed.error.issues.map((i) => i.path.join(".") || "(note)"))];
        throw invalid(paths.join(", "));
      }
      const { text, expiresAt } = parsed.data;
      if (expiresAt != null && Date.parse(expiresAt) <= clock().getTime()) {
        throw invalid("expiresAt must be in the future");
      }
      if (opts.catalog && !(await opts.catalog.get(service))) {
        throw new GateError("catalog.not_found", "That service is not in the catalog.");
      }
      const at = clock().toISOString();
      const rec = await write(service, () => ({
        service,
        text,
        expiresAt: expiresAt ?? null,
        setBy: actorKeyOf(actor),
        setAt: at,
        cleared: false,
      }));
      return viewOf(rec);
    },

    async clear(actor, service) {
      guardOperator(actor);
      const cur = await load(service);
      if (!cur) return null;
      await write(service, () => ({
        service,
        text: "",
        expiresAt: null,
        setBy: actorKeyOf(actor),
        setAt: clock().toISOString(),
        cleared: true,
      }));
      return viewOf(cur);
    },
  };
};
