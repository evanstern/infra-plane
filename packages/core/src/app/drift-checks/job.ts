// The drift.check job kind (spec 073 FR-001, record): runs one drift check (stack, config and IaC
// evidence), stores one `drift-check` record and, for stacks opted in, proposes a deploy plan
// through the gate. It never approves or applies, and it never applies IaC. The summary holds
// counts only; rows name stack keys and workspace ids with a result word.
import { z } from "zod";
import { defineJob, type JobKind, type JobRow } from "../scheduler/job-types.js";
import { configDrifted, type DriftCheckService, stackDrifted, summaryOf } from "./service.js";

export const DRIFT_CHECK_JOB_ID = "drift.check";

export const createDriftCheckJob = (service: Pick<DriftCheckService, "run">): JobKind =>
  defineJob({
    id: DRIFT_CHECK_JOB_ID,
    title: "Drift check",
    input: z.object({}).strict(),
    effect: "record",
    async run(ctx) {
      const check = await service.run({
        scheduleRunId: ctx.runId ?? null,
        deadline: ctx.deadline,
      });
      if (check.outcome === "failed") {
        return {
          outcome: "failed",
          summary: check.error ?? "every source failed",
        };
      }
      const rows: JobRow[] = [];
      for (const s of check.stacks) {
        if (s.skipped !== null) {
          rows.push({ subject: s.key, kind: "stack", result: "skipped", detail: s.skipped });
        } else if (stackDrifted(s) || configDrifted(s)) {
          const kinds = [stackDrifted(s) ? "stack" : null, configDrifted(s) ? "config" : null];
          rows.push({
            subject: s.key,
            kind: "stack",
            result: "drifted",
            detail: kinds.filter((k) => k !== null).join("+"),
          });
        }
      }
      for (const w of check.workspaces) {
        if (w.state !== "in-sync") {
          rows.push({ subject: w.id, kind: "iac", result: w.state, detail: w.errorWord });
        }
      }
      for (const r of check.reconcile) {
        if (r.planId !== null) {
          rows.push({ subject: r.stack, kind: "reconcile", result: r.reason, detail: r.planId });
        }
      }
      const sum = summaryOf(check);
      return {
        outcome: "succeeded",
        summary:
          `checked ${sum.stacksChecked} stacks: ${sum.stacksDrifted} drifted, ` +
          `${sum.configDrifted} with config drift; ` +
          `${check.workspaces.length} IaC workspaces: ${sum.workspacesDrifted} drifted, ` +
          `${sum.workspacesFailed} failed; ${sum.plansProposed} plans proposed`,
        rows,
      };
    },
  });
