// The incident.draft job kind (spec 066 D9): drafts the postmortem of a resolved incident through
// the service, so a schedule or an operator can run it again for one that has no draft. An
// existing draft is kept; the run says so.
import { z } from "zod";
import { isGateError } from "../../domain/plan.js";
import { defineJob, type JobKind } from "../scheduler/job-types.js";
import type { IncidentService } from "./service.js";

export const INCIDENT_DRAFT_JOB_ID = "incident.draft";

export const createIncidentDraftJob = (incidents: Pick<IncidentService, "draft">): JobKind =>
  defineJob({
    id: INCIDENT_DRAFT_JOB_ID,
    title: "Draft an incident postmortem",
    input: z.object({ incidentId: z.string().min(1) }).strict(),
    effect: "record",
    async run(_ctx, input) {
      try {
        const view = await incidents.draft(input.incidentId);
        return {
          outcome: "succeeded",
          summary: `postmortem draft ready (${view.origin}${view.fallback ? `, ${view.fallback}` : ""})`,
          rows: [{ incident: input.incidentId, origin: view.origin, version: view.version }],
        };
      } catch (err) {
        if (isGateError(err)) return { outcome: "failed", summary: err.code };
        throw err;
      }
    },
  });
