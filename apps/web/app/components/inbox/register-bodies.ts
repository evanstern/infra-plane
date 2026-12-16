// The evidence bodies this app ships (spec 034 D1): one registration per item kind that has one.
import { registerEvidenceBody } from "./evidence-bodies";
import { PlanItemBody } from "./plan-item-body";
import { RunWaitingEvidence } from "./run-waiting-evidence";

registerEvidenceBody("run.waiting", RunWaitingEvidence);
// A plan item shows the plan block in place of its single link to the plan page (spec 149).
registerEvidenceBody("plan.pending", PlanItemBody);
registerEvidenceBody("plan.approved-not-run", PlanItemBody);
