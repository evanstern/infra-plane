// The hygiene.collect job kind (spec 048 D4, record): collects every target of the host-facts port
// with at most four in flight and a deadline for each, and stores one `host-facts` record per
// target per run. A target that fails is recorded with its error word and the run goes on; the run
// fails only when every target failed. A target whose entity is not in the inventory is not
// collected and is named in the summary. Rows and the summary hold entity keys and words only.
import type { HostErrorWord } from "@infra-plane/contracts";
import { z } from "zod";
import { type HostFactsPort, type HostTarget, isHostFactsError } from "../../ports/host-facts.js";
import type { RecordStorePort } from "../../ports/record-store.js";
import type { InventoryService } from "../inventory.js";
import { defineJob, type JobKind, type JobRow } from "../scheduler/job-types.js";
import { createHostFactsStore } from "./records.js";
import { hostNameOf } from "./service.js";

export const HYGIENE_COLLECT_JOB_ID = "hygiene.collect";
export const HYGIENE_PARALLEL = 4;
/** The longest one target may take, whatever the run's own deadline is. */
export const HYGIENE_TARGET_DEADLINE_MS = 120_000;

export interface HygieneCollectOptions {
  readonly port: HostFactsPort;
  readonly store: RecordStorePort;
  readonly inventory: Pick<InventoryService, "snapshot">;
  readonly clock: () => Date;
  /** Default 4. */
  readonly parallel?: number;
  /** Default two minutes. */
  readonly targetDeadlineMs?: number;
}

type Outcome =
  | {
      readonly entity: string;
      readonly ok: true;
      readonly pending: number | null;
      readonly security: number | null;
    }
  | { readonly entity: string; readonly ok: false; readonly word: HostErrorWord };

export const createHygieneCollectJob = (opts: HygieneCollectOptions): JobKind => {
  const records = createHostFactsStore(opts.store);
  const parallel = opts.parallel ?? HYGIENE_PARALLEL;
  const targetMs = opts.targetDeadlineMs ?? HYGIENE_TARGET_DEADLINE_MS;

  const collectOne = async (target: HostTarget, runDeadline: Date): Promise<Outcome> => {
    const started = opts.clock();
    const limit = Math.max(0, Math.min(targetMs, runDeadline.getTime() - started.getTime()));
    const deadline = new Date(started.getTime() + limit);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("deadline")), limit);
    });
    let word: HostErrorWord | null = null;
    let facts = null;
    try {
      facts = await Promise.race([opts.port.collect(target, deadline), timeout]);
    } catch (err) {
      word = isHostFactsError(err)
        ? err.word
        : err instanceof Error && err.message === "deadline"
          ? "timeout"
          : "unreachable";
    } finally {
      clearTimeout(timer);
    }
    await records.append(target.entity, { at: opts.clock(), error: word, facts });
    if (word !== null || facts === null)
      return { entity: target.entity, ok: false, word: word ?? "unreachable" };
    return {
      entity: target.entity,
      ok: true,
      pending: facts.updates?.pending ?? null,
      security: facts.updates?.security ?? null,
    };
  };

  return defineJob({
    id: HYGIENE_COLLECT_JOB_ID,
    title: "Collect host hygiene",
    input: z.object({}).strict(),
    effect: "record",
    async run(ctx) {
      await opts.port.refresh?.();
      const all = opts.port.targets();
      const inInventory = all.filter((t) => hostNameOf(t.entity, opts.inventory) !== null);
      const ignored = all.filter((t) => !inInventory.includes(t)).map((t) => t.entity);
      const ignoredNote =
        ignored.length > 0 ? `; not in the inventory, ignored: ${ignored.join(", ")}` : "";
      if (inInventory.length === 0) {
        return {
          outcome: "succeeded",
          summary: `no hosts to collect${ignoredNote}`,
        };
      }
      const outcomes: Outcome[] = new Array(inInventory.length);
      let next = 0;
      const worker = async (): Promise<void> => {
        while (next < inInventory.length) {
          const i = next++;
          const target = inInventory[i] as HostTarget;
          outcomes[i] = await collectOne(target, ctx.deadline);
        }
      };
      await Promise.all(Array.from({ length: Math.min(parallel, inInventory.length) }, worker));
      const rows: JobRow[] = outcomes.map((o) =>
        o.ok
          ? { entity: o.entity, result: "collected", pending: o.pending, security: o.security }
          : { entity: o.entity, result: o.word, pending: null, security: null },
      );
      const failed = outcomes.filter((o): o is Extract<Outcome, { ok: false }> => !o.ok);
      const failedNote =
        failed.length > 0
          ? `; failed: ${failed.map((f) => `${f.entity} (${f.word})`).join(", ")}`
          : "";
      return {
        outcome: failed.length === outcomes.length ? "failed" : "succeeded",
        summary: `${outcomes.length - failed.length} of ${outcomes.length} hosts collected${failedNote}${ignoredNote}`,
        rows,
      };
    },
  });
};
