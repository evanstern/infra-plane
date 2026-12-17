// The weekly retrospective's wiring (spec 177): the runner, the service the API calls, the job kind
// an operator may schedule, and the tick that runs IP_RETRO_SCHEDULE. Built only when at least one
// miner is enabled (IP_RETRO_MINERS); with none, nothing is built and nothing runs.
//
// The guard (spec 173) is wired through two seams. `screenProposal` is the guard's memory stage
// (the same `screenProposal` knowledge capture uses), with origin `retrospective:<finding kind>`;
// a flag or block taints the proposal. `turnTainted` reads the audit rows of a turn: a finding
// resting on a tainted turn is tainted. With no guard configured neither is passed, and nothing is
// screened or tainted by its turn.

import { validatePolicySnippet } from "@infra-plane/authz-cedar";
import type { RecordStorePort } from "@infra-plane/core";
import {
  type AuditEntry,
  type AuditService,
  createLessonCapture,
  createRetroMemory,
  createRetroRunner,
  createRetroService,
  createRetrospectiveJob,
  createRetroTick,
  createRunbookCapture,
  createWording,
  type EvalDraftService,
  type GuardPort,
  type InboxService,
  type JobKind,
  type LlmProviderPort,
  type MemoryPort,
  type MemoryService,
  type QaCapture,
  RETRO_MINERS,
  type RetroService,
  screenProposal,
} from "@infra-plane/core";
import type { Config } from "./config.js";

export interface BuiltRetrospective {
  readonly service: RetroService;
  readonly job: JobKind;
  /** Driven by the 30 second ticker; runs the weekly slot when it is due. */
  readonly tick: () => Promise<void>;
}

export const buildRetrospective = (d: {
  readonly config: Pick<Config, "retro" | "timeZone">;
  readonly store: RecordStorePort;
  readonly clock: () => Date;
  readonly audit: Pick<AuditService, "record">;
  readonly inbox: Pick<InboxService, "openResearch">;
  readonly evalDrafts: Pick<EvalDraftService, "create">;
  readonly llm: LlmProviderPort | null;
  /**
   * Lesson capture (spec 182): `capture` is read lazily, because the capture service is built
   * after the retrospective; `available` is whether a writable knowledge store is configured.
   */
  readonly lessons?: {
    readonly capture: () => Pick<QaCapture, "submit">;
    readonly available: () => boolean;
  };
  /**
   * Runbook drafts (spec 183): `capture` is read lazily as for lessons; `repos` are the forge
   * repositories a runbook change may target (none: capture is off); `current` reads a file on
   * `main`; `cellTool` is the runbook rule for which operations a cell may name; `cellTools` lists
   * the cell tools of every existing runbook, so a covered sequence is not proposed again.
   */
  readonly runbooks?: {
    readonly capture: () => Pick<QaCapture, "submit">;
    readonly repos: () => readonly string[];
    readonly current?: (repo: string, path: string) => Promise<string | null>;
    readonly cellTool?: (tool: string) => boolean;
    readonly cellTools?: () => Promise<readonly (readonly string[])[]>;
  };
  /**
   * The memory wiki (spec 185): the service files and decides notes, the port reads them. Absent
   * (IP_MEMORY unset): the memory miner's findings are counted skipped and nothing is filed.
   */
  readonly memory?: { readonly service: MemoryService; readonly port: MemoryPort } | null;
  /** The guard chain when one is enabled; absent leaves wording unscreened and turns untainted. */
  readonly guard?: GuardPort | null;
}): BuiltRetrospective | null => {
  if (d.config.retro.miners.length === 0) return null;
  let service: RetroService | undefined;
  const lessons = d.lessons
    ? createLessonCapture({
        store: d.store,
        clock: d.clock,
        capture: d.lessons.capture,
        available: d.lessons.available,
      })
    : undefined;
  const runbooks = d.runbooks
    ? createRunbookCapture({
        store: d.store,
        clock: d.clock,
        capture: d.runbooks.capture,
        repos: d.runbooks.repos,
        ...(d.runbooks.current ? { current: d.runbooks.current } : {}),
      })
    : undefined;
  const guard = d.guard ?? null;
  const memory = d.memory
    ? createRetroMemory({ service: d.memory.service, port: d.memory.port })
    : undefined;
  const screen = guard
    ? async (text: string, origin: string) => {
        const v = await screenProposal(guard, text, { kind: "memory-proposal", id: origin });
        return { decision: v.decision, reasons: v.reasons };
      }
    : undefined;
  const turnTainted = guard
    ? async (turnId: string): Promise<boolean> => {
        const page = await d.store.query<AuditEntry>(
          "audit",
          { where: { turnId } },
          { limit: 200 },
        );
        return page.items.some((row) => row.guard?.taint === "tainted");
      }
    : undefined;
  const runner = createRetroRunner({
    store: d.store,
    clock: d.clock,
    miners: RETRO_MINERS,
    config: d.config.retro,
    lessonCaptureOn: () => lessons?.available() === true,
    runbookCaptureOn: () => runbooks?.available() === true,
    // Policy hints: a snippet is checked against the generated schema before it is filed (spec 184).
    validatePolicy: (cedar) => validatePolicySnippet(cedar),
    // Memory notes (spec 185): the runner may only file a pending note; it is given no accept.
    ...(memory ? { memory } : {}),
    timeZone: d.config.timeZone,
    ...(d.runbooks?.cellTool ? { cellTool: d.runbooks.cellTool } : {}),
    ...(d.runbooks?.cellTools ? { runbookCellTools: d.runbooks.cellTools } : {}),
    ...(turnTainted ? { turnTainted } : {}),
    wording: createWording({
      ...(d.llm ? { llm: d.llm } : {}),
      ...(screen ? { screenProposal: screen } : {}),
      clock: d.clock,
    }),
    onRun: (run, actor) => (service as RetroService).auditRun(run, actor),
  });
  service = createRetroService({
    store: d.store,
    clock: d.clock,
    runner,
    audit: d.audit,
    inbox: d.inbox,
    evalDrafts: d.evalDrafts,
    ...(lessons ? { lessons } : {}),
    ...(runbooks ? { runbooks } : {}),
    ...(memory ? { memory } : {}),
    // The API routes write one audit row per call, as every other route does.
    auditedByCaller: true,
  });
  const ticker = createRetroTick({
    runner,
    config: d.config.retro,
    timeZone: d.config.timeZone,
    clock: d.clock,
  });
  return { service, job: createRetrospectiveJob(runner), tick: () => ticker.tick() };
};
