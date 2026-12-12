// Runbook operations (spec 118 D7, ADR-0074). `runbook_list`, `runbook_get` and `runbook_get_run`
// are reads the default agent tool set offers. Starting, stepping and skipping are `record`
// operations an operator confirms and stay out of every agent set (OPERATOR_ONLY_OPERATIONS);
// an agent running a runbook is a later card. A step that writes goes through the normal plan
// gate: its own confirmation is the preview, and the plan is approved on its plan page.
import {
  runbookIdSchema,
  runbookRunIdSchema,
  runbookSkipRequestSchema,
  runbookStartRequestSchema,
  runbookStepRequestSchema,
} from "@infra-plane/contracts";
import { z } from "zod";
import { GateError, isGateError } from "../../domain/plan.js";
import type { RunbookCallContext, RunbookService } from "../runbooks/service.js";
import { defineOperation } from "./registry.js";
import {
  type OperationContext,
  type OperationServices,
  type RecordPreview,
  refusalOf,
} from "./types.js";

const READ_ONLY = { readOnly: true, destructive: false, idempotent: true } as const;
const WRITE = { readOnly: false, destructive: false, idempotent: false } as const;
const runId = runbookRunIdSchema.describe("The run id, from runbook_start_run or runbook_get_run.");

const serviceOf = (services: OperationServices): RunbookService => {
  if (!services.runbooks) throw new GateError("unsupported", "Runbooks are not configured.");
  return services.runbooks;
};

const gated = async <T>(fn: () => Promise<T>): Promise<T> => {
  try {
    return await fn();
  } catch (err) {
    if (isGateError(err)) throw refusalOf(err);
    throw err;
  }
};

const callOf = (ctx: OperationContext): RunbookCallContext => ({
  actor: ctx.actor,
  surface: ctx.via === "assistant" || ctx.caller === undefined ? "ui" : "mcp",
});

export const runbookList = defineOperation({
  id: "runbook_list",
  description:
    "Lists the runbooks the document sources hold: title, source, how many steps can run in " +
    "infra-plane, and the newest run of each.",
  input: z.object({}),
  effect: "read",
  hints: READ_ONLY,
  run: async ({ services }) => ({ ...(await gated(() => serviceOf(services).list())) }),
});

export const runbookGet = defineOperation({
  id: "runbook_get",
  description:
    "Reads one runbook as parsed: its parameters and its text in order, with each runnable step " +
    "(tool and input) or the reason a step cannot run.",
  input: z.object({ runbookId: runbookIdSchema.describe("The runbook id, from runbook_list.") }),
  effect: "read",
  hints: READ_ONLY,
  audit: { target: (a) => ({ runbookId: a.runbookId }) },
  evidence: { target: (a) => `runbook ${a.runbookId}` },
  run: async ({ services }, { runbookId }) => {
    const v = await gated(() => serviceOf(services).get(runbookId));
    if (!v) throw refusalOf({ code: "not-found", message: `no such runbook: ${runbookId}` });
    return { ...v };
  },
});

export const runbookGetRun = defineOperation({
  id: "runbook_get_run",
  description:
    "Reads one runbook run: the pinned version, its parameters, and every step with its state, " +
    "result summary, raw result, plan and audit entry.",
  input: z.object({ runId }),
  effect: "read",
  hints: READ_ONLY,
  audit: { target: (a) => ({ runId: a.runId }) },
  run: async ({ services }, a) => ({
    ...(await gated(() => serviceOf(services).getRun(a.runId))),
  }),
});

export const runbookStartRun = defineOperation({
  id: "runbook_start_run",
  description:
    "Starts a run of a runbook: pins the document version, fills the parameters and records one " +
    "pending step per cell. Nothing runs until each step is run.",
  input: runbookStartRequestSchema,
  effect: "record",
  hints: WRITE,
  audit: {
    target: (a) => ({ runbookId: a.runbookId }),
    resultTarget: (r) => ({ runId: String(r.id), runbookId: String(r.runbookId) }),
  },
  preview: async ({ services }, a): Promise<RecordPreview> => {
    const v = await gated(() => serviceOf(services).get(a.runbookId));
    if (!v) throw refusalOf({ code: "not-found", message: `no such runbook: ${a.runbookId}` });
    return {
      summary: `Start a run of ${v.title} (${v.runnableSteps} runnable steps)`,
      reasonRequired: false,
      records: [{ kind: "runbook", id: v.id, label: v.title, state: "new run" }],
    };
  },
  run: async (ctx, a) => ({
    ...(await gated(() => serviceOf(ctx.services).start(callOf(ctx), a))),
  }),
});

export const runbookRunStep = defineOperation({
  id: "runbook_run_step",
  description:
    "Runs the next step of a run, or the named one when it is the next. A read step runs; a step " +
    "that writes proposes a plan and waits for its approval on the plan page. toNextWrite runs " +
    "consecutive read steps up to the next write.",
  input: z.object({ runId }).extend({
    step: runbookStepRequestSchema.shape.step,
    toNextWrite: runbookStepRequestSchema.shape.toNextWrite,
  }),
  effect: "record",
  hints: WRITE,
  audit: { target: (a) => ({ runId: a.runId }) },
  preview: async ({ services }, a): Promise<RecordPreview> => {
    const run = await gated(() => serviceOf(services).getRun(a.runId));
    const idx = a.step ?? run.nextStep;
    const s = idx === null ? undefined : run.steps.find((x) => x.index === idx);
    return {
      summary: s
        ? `Run step ${s.index + 1} of ${run.runbookTitle}: ${s.title ?? s.tool ?? "step"}`
        : `Run the next step of ${run.runbookTitle}`,
      reasonRequired: false,
      records: [{ kind: "runbook-run", id: run.id, label: run.runbookTitle, state: run.state }],
    };
  },
  run: async (ctx, a) => {
    const out = await gated(() =>
      serviceOf(ctx.services).runStep(callOf(ctx), a.runId, {
        ...(a.step === undefined ? {} : { step: a.step }),
        ...(a.toNextWrite === undefined ? {} : { toNextWrite: a.toNextWrite }),
        // The operator's confirmation of this operation is the confirmation of the step.
        confirm: true,
      }),
    );
    return { ...out.run };
  },
});

export const runbookSkipStep = defineOperation({
  id: "runbook_skip_step",
  description: "Skips one step of a run, recording the reason. The run then moves on.",
  input: z.object({ runId }).extend({
    step: runbookSkipRequestSchema.shape.step,
    reason: runbookSkipRequestSchema.shape.reason,
  }),
  effect: "record",
  hints: WRITE,
  audit: { target: (a) => ({ runId: a.runId, step: a.step }) },
  preview: async ({ services }, a): Promise<RecordPreview> => {
    const run = await gated(() => serviceOf(services).getRun(a.runId));
    return {
      summary: `Skip step ${a.step + 1} of ${run.runbookTitle}: ${a.reason}`,
      reasonRequired: false,
      records: [{ kind: "runbook-run", id: run.id, label: run.runbookTitle, state: run.state }],
    };
  },
  run: async (ctx, a) => ({
    ...(await gated(() =>
      serviceOf(ctx.services).skipStep(callOf(ctx), a.runId, a.step, a.reason),
    )),
  }),
});

export const runbookOperations = [
  runbookList,
  runbookGet,
  runbookGetRun,
  runbookStartRun,
  runbookRunStep,
  runbookSkipStep,
];
