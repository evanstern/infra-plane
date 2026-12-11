// The operations API: types, registry, the audit-wrapping invoker, and every operation.

import { queryAudit, verifyAudit } from "./audit.js";
import { getBackupSubject, listBackups } from "./backups.js";
import { inboxDismiss, inboxItem, inboxList, inboxSnooze, inboxUndo } from "./inbox.js";
import { getVm, listNodes, listVms } from "./inventory.js";
import { applyChange, getPlan, getTaskLog, listPlans, planChange } from "./plans.js";
import {
  askQuestion,
  getAnswer,
  getAnswerFreshness,
  getConversation,
  listConversations,
} from "./qa.js";
import { createRegistry } from "./registry.js";
import { listSnapshots } from "./snapshots.js";
import { whoami } from "./whoami.js";

export * from "./invoke.js";
export * from "./registry.js";
export * from "./tool-sets.js";
export * from "./types.js";

/** Every operation, in the order tools/list has always shown them. */
export const operationRegistry = createRegistry([
  whoami,
  listNodes,
  listVms,
  getVm,
  planChange,
  getPlan,
  applyChange,
  getTaskLog,
  listPlans,
  listSnapshots,
  listBackups,
  getBackupSubject,
  queryAudit,
  verifyAudit,
  askQuestion,
  getAnswer,
  getAnswerFreshness,
  listConversations,
  getConversation,
  inboxList,
  inboxItem,
  inboxSnooze,
  inboxDismiss,
  inboxUndo,
]);
