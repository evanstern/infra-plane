// The retrospective runner (spec 177 D1-D6): owns windowing, de-dup, wording, screening and
// filing for the miners it is given. Miners find patterns; the runner never accepts anything.
// With no miner enabled `run` does nothing at all: no read, no record.
import type { Actor } from "../../domain/audit.js";
import { newId } from "../../domain/ids.js";
import type { RecordStorePort } from "../../ports/record-store.js";
import type { RetroConfig } from "./config.js";
import { type RetroMemoryFiler, retroKeyOf, syncMemoryStates } from "./memory-filing.js";
import {
  RETRO_DEDUP_DAYS,
  RETRO_SCHEMA_VERSION,
  type RetroProposal,
  type RetroRunRecord,
} from "./record.js";
import type { Finding, MinerContext, RetrospectiveMiner } from "./types.js";
import { readAuditWindow } from "./window.js";
import { type RetroWording, templateWording } from "./wording.js";

const DAY_MS = 86_400_000;
const PAGE = 100;
const MAX_PAGES = 100;

export type RetroRunOutcome =
  | { readonly state: "disabled" }
  | { readonly state: "busy" }
  | { readonly state: "complete" | "stopped"; readonly run: RetroRunRecord };

export interface RetroRunnerDeps {
  readonly store: RecordStorePort;
  readonly clock: () => Date;
  /** Every miner the build ships; `config.miners` picks which run. */
  readonly miners: readonly RetrospectiveMiner[];
  readonly config: RetroConfig;
  /** Words a finding (D4). Defaults to the fixed template. */
  readonly wording?: RetroWording;
  readonly turnTainted?: MinerContext["turnTainted"];
  /**
   * Whether lesson capture is configured (spec 182 D4). Absent counts as off: a `lesson-draft`
   * finding could not be accepted, so it is not filed and the run counts it as skipped.
   */
  readonly lessonCaptureOn?: () => boolean;
  /**
   * Whether runbook capture is configured (spec 183 D5). Absent counts as off: a `runbook-draft`
   * finding could not be accepted, so it is not filed and the run counts it as skipped.
   */
  readonly runbookCaptureOn?: () => boolean;
  /** Whether an operation id may be a runbook cell, and the cell tools of existing runbooks. */
  readonly cellTool?: MinerContext["cellTool"];
  readonly runbookCellTools?: MinerContext["runbookCellTools"];
  /** Checks a Cedar snippet against the schema (spec 184 D4); absent: hints carry text only. */
  readonly validatePolicy?: MinerContext["validatePolicy"];
  /**
   * The memory wiki (spec 185): files a pending note. Absent counts as off: a `memory-note`
   * finding could not be filed, so it is not filed and the run counts it as skipped
   * (`memory: memory-off`). The type has no accept.
   */
  readonly memory?: RetroMemoryFiler;
  /** The zone the memory miner reads weekdays and hours in (IP_TIMEZONE); default UTC. */
  readonly timeZone?: string;
  /** Called after each run is stored; the service uses it to write the run's audit row. */
  readonly onRun?: (run: RetroRunRecord, actor: Actor) => Promise<void>;
}

export interface RetroRunner {
  run(actor: Actor, trigger: "schedule" | "manual"): Promise<RetroRunOutcome>;
  /** Every run, newest first. */
  runs(): Promise<RetroRunRecord[]>;
}

export const listRetroRuns = async (store: RecordStorePort): Promise<RetroRunRecord[]> => {
  const out: RetroRunRecord[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < MAX_PAGES; i++) {
    const page = await store.query<RetroRunRecord>(
      "retro-run",
      {},
      { limit: PAGE, ...(cursor !== undefined ? { cursor } : {}) },
    );
    out.push(...page.items);
    if (page.nextCursor === null) break;
    cursor = page.nextCursor;
  }
  return out.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
};

/**
 * Whether an earlier run's proposal keeps a finding from being proposed again (D6): a key still
 * open always does; a key decided within 90 days does unless the finding now cites at least twice
 * the evidence it had when it was decided.
 */
export const suppressedBy = (
  finding: Pick<Finding, "key" | "evidence">,
  earlier: readonly RetroRunRecord[],
  now: Date,
): boolean => {
  for (const run of earlier) {
    for (const p of run.proposals) {
      if (p.key !== finding.key) continue;
      if (p.state === "open") return true;
      const at = p.decidedAt === null ? null : new Date(p.decidedAt).getTime();
      if (at === null || now.getTime() - at > RETRO_DEDUP_DAYS * DAY_MS) continue;
      const before = p.evidenceAtDecision ?? p.evidence.length;
      if (finding.evidence.length < before * 2) return true;
    }
  }
  return false;
};

export const createRetroRunner = (deps: RetroRunnerDeps): RetroRunner => {
  const { store, clock, config } = deps;
  const enabled = deps.miners.filter((m) => config.miners.includes(m.id));
  const wording = deps.wording ?? templateWording;
  let running = false;

  const write = async (record: RetroRunRecord): Promise<void> => {
    await store.put("retro-run", record);
  };

  const base = (
    now: Date,
    trigger: "schedule" | "manual",
    anchor: { seq: number; hash: string } | null,
  ) => ({
    version: 1,
    createdAt: now,
    schema: RETRO_SCHEMA_VERSION as typeof RETRO_SCHEMA_VERSION,
    updatedAt: now.toISOString(),
    trigger: trigger as "schedule" | "manual",
    miners: enabled.map((m) => m.id),
    windowFrom: new Date(now.getTime() - config.windowDays * DAY_MS).toISOString(),
    windowTo: now.toISOString(),
    rowsRead: 0,
    fromSeq: null,
    toSeq: anchor?.seq ?? null,
    toHash: anchor?.hash ?? null,
    found: 0,
    deduped: 0,
    capped: 0,
  });

  return {
    runs: () => listRetroRuns(store),

    async run(actor, trigger) {
      if (enabled.length === 0) return { state: "disabled" };
      if (running) return { state: "busy" };
      running = true;
      try {
        const now = clock();
        const listed = await listRetroRuns(store);
        // A memory note decided on the memory page counts as decided here too (spec 185 D3, D4).
        const earlier = deps.memory
          ? await syncMemoryStates({ store, clock, memory: deps.memory }, listed)
          : listed;
        const last = earlier.find((r) => r.state === "complete" && r.toSeq !== null);
        const anchor =
          last && last.toSeq !== null && last.toHash !== null
            ? { seq: last.toSeq, hash: last.toHash }
            : null;

        const read = await readAuditWindow(store, {
          anchor,
          now,
          windowDays: config.windowDays,
        });
        if (!read.ok) {
          const run: RetroRunRecord = {
            ...base(now, trigger, anchor),
            id: newId("retro-run"),
            state: "stopped" as const,
            reason: `The audit chain did not verify: ${read.reason}. Nothing was proposed.`,
            proposals: [],
          };
          await write(run);
          await deps.onRun?.(run, actor);
          return { state: "stopped", run };
        }

        const window = read.window;
        const found: Finding[] = [];
        if (window) {
          const ctx: MinerContext = {
            now,
            records: { get: (type, id) => store.get(type, id) },
            gapMinQuestions: config.gapMinQuestions,
            lessonFixWindowMin: config.lessonFixWindowMin,
            lessonMinRepeats: config.lessonMinRepeats,
            runbookGapMin: config.runbookGapMin,
            runbookMinLen: config.runbookMinLen,
            runbookMinCount: config.runbookMinCount,
            hintDenyMin: config.hintDenyMin,
            hintApproveMin: config.hintApproveMin,
            memoryMinRepeats: config.memoryMinRepeats,
            memoryDeclineMin: config.memoryDeclineMin,
            memoryRoutineMin: config.memoryRoutineMin,
            windowDays: config.windowDays,
            ...(deps.timeZone ? { timeZone: deps.timeZone } : {}),
            ...(deps.validatePolicy ? { validatePolicy: deps.validatePolicy } : {}),
            ...(deps.cellTool ? { cellTool: deps.cellTool } : {}),
            ...(deps.runbookCellTools ? { runbookCellTools: deps.runbookCellTools } : {}),
            ...(deps.turnTainted ? { turnTainted: deps.turnTainted } : {}),
          };
          for (const miner of enabled) {
            for (const f of await miner.mine(window, ctx)) {
              if (f.evidence.length === 0) continue;
              found.push({ ...f, key: `${miner.id}:${f.key}` });
            }
          }
        }

        const skipped: Record<string, number> = {};
        const fileable = found.filter((f) => {
          const kind = f.proposal.action.kind;
          const reason =
            kind === "lesson-draft" && deps.lessonCaptureOn?.() !== true
              ? "lessons: capture-off"
              : kind === "runbook-draft" && deps.runbookCaptureOn?.() !== true
                ? "runbook-drafts: capture-off"
                : kind === "memory-note" && deps.memory === undefined
                  ? "memory: memory-off"
                  : null;
          if (reason === null) return true;
          skipped[reason] = (skipped[reason] ?? 0) + 1;
          return false;
        });

        // A note that already carries the finding's key, accepted or pending, is not filed again.
        const noted = deps.memory ? await deps.memory.taggedKeys() : new Set<string>();
        const seen = new Set<string>();
        const fresh = fileable.filter((f) => {
          if (seen.has(f.key)) return false;
          seen.add(f.key);
          const tag = retroKeyOf(f.proposal.action);
          if (tag !== null && noted.has(tag)) return false;
          return !suppressedBy(f, earlier, now);
        });
        fresh.sort((a, b) => b.evidence.length - a.evidence.length || a.key.localeCompare(b.key));
        const kept = fresh.slice(0, config.maxProposals);

        const proposals: RetroProposal[] = [];
        for (const f of kept) {
          const w = await wording(f);
          let tainted = f.tainted || w.flagged;
          const taintReasons = [
            ...(f.tainted ? ["A source row was in a tainted turn."] : []),
            ...w.reasons,
          ];
          let action = f.proposal.action;
          let resultId: string | null = null;
          let blocked = false;
          if (action.kind === "memory-note" && deps.memory) {
            // Filing creates a PENDING note and nothing more; only the operator accepts it.
            const hold = w.blocked === true ? "block" : tainted ? "flag" : null;
            try {
              const { note, review } = await deps.memory.propose(
                actor,
                { title: w.title, body: w.body, tags: action.tags },
                {
                  proposer: { kind: "miner", id: "memory" },
                  auditSeqs: f.evidence.slice(0, 50).map((e) => ({ seq: e.seq, hash: e.hash })),
                  ...(hold
                    ? {
                        hold: {
                          decision: hold,
                          reasons: (taintReasons.length > 0
                            ? taintReasons
                            : ["Held for review."]
                          ).map((m) => ({
                            code: hold === "block" ? "wording-blocked" : "retrospective-taint",
                            message: m.slice(0, 300),
                          })),
                        },
                      }
                    : {}),
                },
              );
              resultId = note.id;
              blocked = review === "blocked";
              if (review !== "clean") {
                tainted = true;
                for (const v of note.provenance.verdicts) {
                  for (const r of v.reasons) {
                    if (!taintReasons.includes(r.message)) taintReasons.push(r.message);
                  }
                }
              }
              action = { ...action, title: w.title, body: w.body };
            } catch {
              skipped["memory: file-failed"] = (skipped["memory: file-failed"] ?? 0) + 1;
              continue;
            }
          }
          proposals.push({
            id: `p${proposals.length + 1}`,
            key: f.key,
            minerId: f.key.slice(0, f.key.indexOf(":")),
            kind: f.kind,
            title: w.title,
            body: w.body,
            wording: w.by,
            tainted,
            taintReasons,
            ...(blocked ? { blocked: true } : {}),
            evidence: f.evidence,
            facts: f.facts,
            action,
            state: "open",
            decidedAt: null,
            decidedBy: null,
            evidenceAtDecision: null,
            resultId,
          });
        }

        const run: RetroRunRecord = {
          ...base(
            now,
            trigger,
            window ? { seq: window.toSeq, hash: window.rows.at(-1)?.hash ?? "" } : anchor,
          ),
          id: newId("retro-run"),
          state: "complete" as const,
          reason: null,
          rowsRead: window?.rows.length ?? 0,
          fromSeq: window?.fromSeq ?? null,
          found: found.length,
          deduped: fileable.length - fresh.length,
          ...(Object.keys(skipped).length > 0 ? { skipped } : {}),
          capped: fresh.length - kept.length,
          proposals,
        };
        await write(run);
        await deps.onRun?.(run, actor);
        return { state: "complete", run };
      } finally {
        running = false;
      }
    },
  };
};
