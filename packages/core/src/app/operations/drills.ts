// The read-only restore-drill operation (spec 049 D8): list_drills serves the same body as
// GET /api/drills. It exists only when drills are configured, so otherwise it is left out of every
// tool set (ADR-0022 point 4). Writes go through plan_change (drill.run, drill.cleanup).
import { subjectKeySchema } from "@infra-plane/contracts";
import { z } from "zod";
import { GateError, isGateError } from "../../domain/plan.js";
import { drillsResponseOf } from "../drills/response.js";
import { defineOperation } from "./registry.js";
import { refusalOf } from "./types.js";

export const listDrills = defineOperation({
  id: "list_drills",
  description:
    "Lists restore drills: for one backup subject (vm:<vmid>) or every subject, each drill plan " +
    "with its status, outcome, the backup it restored, the restore proof it wrote and the checks " +
    "that failed, newest first; the declared checks; and the throwaway targets left behind. " +
    "Propose a drill with plan_change (drill.run).",
  input: z.object({
    subject: subjectKeySchema.optional().describe("A subject such as vm:9002; omit for every one."),
  }),
  effect: "read",
  requires: { port: "drill", feature: "configured" },
  hints: { readOnly: true, destructive: false, idempotent: true },
  audit: { target: (a) => (a.subject === undefined ? null : { subject: a.subject }) },
  evidence: { target: (a) => (a.subject === undefined ? "all drills" : `drills of ${a.subject}`) },
  run: async ({ services }, { subject }) => {
    if (!services.drills)
      throw refusalOf(new GateError("unsupported", "Restore drills are not configured."));
    try {
      return { ...(await drillsResponseOf(services.drills, subject)) };
    } catch (err) {
      if (isGateError(err)) throw refusalOf(err);
      throw err;
    }
  },
});
