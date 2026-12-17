import type { RecordStorePort, RecordType, StoreCapabilities } from "../ports/record-store.js";

export type RecordRouting = Record<RecordType, { ownerId: string; store: RecordStorePort }>;

const REQUIRED: Record<RecordType, readonly (keyof StoreCapabilities)[]> = {
  plan: ["transactions", "conditionalWrite"],
  approval: ["transactions", "conditionalWrite"],
  "target-counter": ["transactions", "conditionalWrite"],
  audit: ["appendOnly"],
  session: ["conditionalWrite"],
  "agent-key": ["conditionalWrite"],
  "task-log": ["conditionalWrite"],
  conversation: ["transactions", "conditionalWrite"],
  answer: ["transactions", "conditionalWrite"],
  "restore-proof": ["appendOnly"],
  "inbox-disposition": ["conditionalWrite"],
  alert: ["conditionalWrite"],
  "alert-group": ["conditionalWrite"],
  heartbeat: ["conditionalWrite"],
  notification: ["conditionalWrite"],
  schedule: ["conditionalWrite"],
  "schedule-run": ["conditionalWrite"],
  "host-facts": ["conditionalWrite"],
  "host-access": ["conditionalWrite"],
  "backup-skip": ["conditionalWrite"],
  "mcp-upstream": ["conditionalWrite"],
  "mcp-bundle": ["conditionalWrite"],
  sandbox: ["conditionalWrite"],
  "gateway-task": ["conditionalWrite"],
  // One record per operator an agent call needed a sign-in from (spec 180 D7), updated in place.
  "delegation-signin": ["conditionalWrite"],
  "agent-runtime": ["conditionalWrite"],
  "agent-run": ["conditionalWrite"],
  "capacity-sample": ["conditionalWrite"],
  // A declared share is one record per instance and name, updated in place; a remove is a tombstone (spec 082).
  "storage-share": ["conditionalWrite"],
  // Written once and never updated (D1): no compare-and-set, but it must not be a lossy store.
  "agent-report": ["conditionalWrite"],
  // A running deploy is updated as events arrive (spec 058).
  deploy: ["conditionalWrite"],
  // One record per applied network sync, and the managed names of a DNS instance (spec 074).
  "network-sync": ["conditionalWrite"],
  "dns-managed": ["conditionalWrite"],
  incident: ["conditionalWrite"],
  postmortem: ["conditionalWrite"],
  // A proposal is updated as its pull request moves and as it is applied; an apply is written once (spec 076).
  "vm-proposal": ["conditionalWrite"],
  "iac-apply": [],
  // A ring of engine calls per engine, written over by compare-and-set (spec 082 D2).
  "engine-call": ["conditionalWrite"],
  // A run is updated as each step finishes and as its plan settles (spec 118).
  "runbook-run": ["conditionalWrite"],
  // The output of one approved host command, written once under its plan id (spec 119).
  "host-command-run": ["conditionalWrite"],
  // One record per issued credential: ids and times, updated as it is revoked (spec 115).
  credential: ["conditionalWrite"],
  // A role binding is edited in place; a person record is refreshed at each sign-in (spec 113).
  "authz-binding": ["conditionalWrite"],
  "authz-person": ["conditionalWrite"],
  // Model providers, roles and the local-only switch the app overrides the file with (spec 122).
  "model-config": ["conditionalWrite"],
  // One note per service, edited in place; a clear is a tombstone (spec 133).
  "status-note": ["conditionalWrite"],
  // One record per configured wiki, edited in place; a remove is a tombstone (spec 121).
  wiki: ["conditionalWrite"],
  // The push settings and the push cursor are each one record edited in place (spec 123).
  "audit-export": ["conditionalWrite"],
  "audit-export-state": ["conditionalWrite"],
  // One record per discovered device, updated in place; one per applied scan, written once (spec 129).
  "discovered-device": ["conditionalWrite"],
  "network-scan": [],
  // One slot per subject, signal and hour of the retention ring, overwritten by compare-and-set (spec 130).
  "history-point": ["conditionalWrite"],
  // A ring of reads, and one record per finding that is updated as a summary or a bump arrives (spec 075).
  "image-update-check": ["conditionalWrite"],
  "image-update": ["conditionalWrite"],
  // Updated as each case is scored (spec 068), so compare-and-set is needed.
  "eval-run": ["conditionalWrite"],
  // One record per failed task trial, written once (spec 170 D8).
  "eval-transcript": [],
  // A draft eval case is edited in place until it is added to a set (spec 176 D3).
  "eval-case-draft": ["conditionalWrite"],
  // A model comparison is updated in place as its runs start and end (spec 176 D4).
  "eval-matrix": ["conditionalWrite"],
  // The newest guard eval report, one record edited in place (spec 173 D9).
  "guard-eval": ["conditionalWrite"],
  // An open research item the operator asked for on an abstained answer (spec 072 D5).
  "research-item": ["conditionalWrite"],
  // One record per retrospective run; a proposal on it is decided in place (spec 177).
  "retro-run": ["conditionalWrite"],
  // A check is written into a ring slot over the oldest (spec 073), so compare-and-set is needed.
  "drift-check": ["conditionalWrite"],
  // One record per stack, switched on and off in place (spec 073).
  "reconcile-setting": ["conditionalWrite"],
  // Expiry readings are a ring of slots overwritten with compare-and-set; the windows are one record (spec 065).
  "expiry-reading": ["conditionalWrite"],
  "expiry-windows": ["conditionalWrite"],
};

/** Refuses a routing table that splits plan/approval/target-counter or lacks capabilities. */
export const checkRecordOwnership = (routing: RecordRouting): void => {
  const coupled = ["plan", "approval", "target-counter"] as const;
  const owners = new Set(coupled.map((t) => routing[t].ownerId));
  if (owners.size > 1) {
    const detail = coupled.map((t) => `${t}=${routing[t].ownerId}`).join(", ");
    throw new Error(
      `record routing splits plan, approval and target-counter across owners (${detail}); they must share one owning store`,
    );
  }
  if (routing.conversation.ownerId !== routing.answer.ownerId) {
    throw new Error(
      `record routing splits conversation and answer across owners (conversation=${routing.conversation.ownerId}, answer=${routing.answer.ownerId}); they must share one owning store`,
    );
  }
  for (const type of Object.keys(REQUIRED) as RecordType[]) {
    const { ownerId, store } = routing[type];
    const caps = store.capabilities(type);
    const missing = REQUIRED[type].filter((c) => !caps[c]);
    if (missing.length > 0) {
      throw new Error(
        `record owner "${ownerId}" for ${type} lacks required capabilities: ${missing.join(", ")}`,
      );
    }
  }
};
