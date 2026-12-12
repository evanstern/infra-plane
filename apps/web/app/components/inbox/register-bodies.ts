// The evidence bodies this app ships (spec 034 D1): one registration per item kind that has one.
import { registerEvidenceBody } from "./evidence-bodies";
import { RunWaitingEvidence } from "./run-waiting-evidence";

registerEvidenceBody("run.waiting", RunWaitingEvidence);
