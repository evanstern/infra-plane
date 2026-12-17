// The operations API: types, registry, the audit-wrapping invoker, and every operation.

import { getAlertGroup, getDetectorBaseline, listAlertGroups, listDetectors } from "./alerts.js";
import { queryAudit, verifyAudit } from "./audit.js";
import { backupSkipList, backupSkipRemove, backupSkipSet } from "./backup-skip.js";
import { getBackupSubject, listBackups } from "./backups.js";
import { getCoverage, getService, listServices, updateService } from "./catalog.js";
import { listCertRenewals } from "./cert-renewal.js";
import { getBlastRadius, getDependencies } from "./dependencies.js";
import { listDeploys } from "./deploys.js";
import { listDiscoveredDevices } from "./discovery.js";
import { docsOperations } from "./docs.js";
import { getDrift, listDriftChecks } from "./drift.js";
import { listDrills } from "./drills.js";
import { fetchEngineItem, searchEngine } from "./engines.js";
import { expirySetWindows, listExpiry } from "./expiry.js";
import { forgeOpenFixPr } from "./fix-pr.js";
import {
  gatewayUpstreamDisable,
  gatewayUpstreamEnable,
  gatewayUpstreamReset,
  gatewayUpstreamSet,
  gatewayUpstreamsList,
} from "./gateway.js";
import { getEntityHealth, getHealthReport } from "./health.js";
import {
  hostAccessDisable,
  hostAccessEnable,
  hostAccessList,
  hostAccessReset,
  hostAccessSet,
} from "./host-access.js";
import { clearStatusNote, setStatusNote } from "./household.js";
import { getHostHousekeeping } from "./housekeeping.js";
import { getHostHygiene, listHostHygiene } from "./hygiene.js";
import { imageOpenBumpPr, listImageUpdates } from "./image-updates.js";
import { inboxDismiss, inboxItem, inboxList, inboxSnooze, inboxUndo } from "./inbox.js";
import {
  getIncident,
  incidentAcknowledge,
  incidentDeclare,
  incidentDelete,
  incidentMembersSet,
  incidentNoteAdd,
  incidentNoteRemove,
  incidentPlanLink,
  incidentReopen,
  incidentResolve,
  listIncidents,
  postmortemEdit,
  postmortemFile,
  postmortemUnfile,
} from "./incidents.js";
import { getVm, listNodes, listVms } from "./inventory.js";
import { findRunbook, getDocument, reportHypothesis, startInvestigation } from "./investigation.js";
import {
  forgeOpenRunbookChange,
  inboxOpenResearch,
  knowledgeCaptureDecision,
  knowledgeCaptureLesson,
  knowledgeUndoCapture,
} from "./knowledge.js";
import { getKnowledgeGraph } from "./knowledge-graph.js";
import { knowledgeOperations } from "./knowledge-search.js";
import { countLogs, draftLogQuery, logPatterns, queryLogs, queryLogsNative } from "./logs.js";
import { memoryOperations } from "./memory.js";
import {
  modelList,
  modelLocalOnlySet,
  modelProviderRemove,
  modelProviderSet,
  modelRoleSet,
} from "./models.js";
import { listDnsRecords, listRoutes } from "./network.js";
import { nodeResourceOperations } from "./node-resources.js";
import { applyChange, getPlan, getTaskLog, listPlans, planChange } from "./plans.js";
import { listVmProposals, vmPreview, vmPropose } from "./provisioning.js";
import {
  askQuestion,
  getAnswer,
  getAnswerFreshness,
  getConversation,
  listConversations,
} from "./qa.js";
import { createRegistry } from "./registry.js";
import { runbookOperations } from "./runbooks.js";
import { getStack, getWorkloadLogs, listRuntimeHosts } from "./runtime.js";
import {
  scheduleCreate,
  scheduleDelete,
  scheduleList,
  schedulePause,
  scheduleResume,
  scheduleRunNow,
  scheduleRuns,
  scheduleUpdate,
} from "./schedules.js";
import { listSecrets } from "./secrets.js";
import { show } from "./show.js";
import { listSnapshots } from "./snapshots.js";
import {
  getShare,
  getStorageForecast,
  listStorage,
  proposeRemount,
  storageRescan,
} from "./storage.js";
import { listTimeline } from "./timeline.js";
import { uiOperations } from "./ui.js";
import { vmResourceOperations } from "./vm-resources.js";
import { whoami } from "./whoami.js";

export * from "./display-kinds.js";
export * from "./displays.js";
export * from "./docs.js";
export * from "./ext.js";
export { FIX_PR_KINDS, isForbiddenFixPath, OPEN_FIX_PR_OPERATION_ID } from "./fix-pr.js";
export {
  LIST_IMAGE_UPDATES_OPERATION_ID,
  OPEN_BUMP_PR_OPERATION_ID,
} from "./image-updates.js";
export { START_INVESTIGATION_OPERATION_ID } from "./investigation.js";
export * from "./invoke.js";
export {
  CAPTURE_DECISION_OPERATION_ID,
  CAPTURE_LESSON_OPERATION_ID,
  OPEN_RESEARCH_OPERATION_ID,
  OPEN_RUNBOOK_CHANGE_OPERATION_ID,
  UNDO_CAPTURE_OPERATION_ID,
} from "./knowledge.js";
export * from "./wikis.js";

import { auditExportOperations } from "./audit-export.js";
import { wikiOperations } from "./wikis.js";

export * from "./audit-export.js";

export * from "./knowledge-search.js";
export * from "./memory.js";
export { APPLY_CHANGE_OPERATION_ID, PLAN_CHANGE_OPERATION_ID } from "./plans.js";
export * from "./registry.js";
export { SHOW_OPERATION_ID, show } from "./show.js";
export * from "./tool-sets.js";
export * from "./types.js";
export * from "./ui.js";
export { untrusted, unwrapUntrusted } from "./untrusted.js";

/** Every operation, in the order tools/list has always shown them. */
export const operationRegistry = createRegistry([
  whoami,
  listNodes,
  listVms,
  getVm,
  planChange,
  ...vmResourceOperations,
  ...nodeResourceOperations,
  getPlan,
  applyChange,
  getTaskLog,
  listPlans,
  listSnapshots,
  listBackups,
  getBackupSubject,
  listRuntimeHosts,
  getStack,
  getWorkloadLogs,
  queryLogs,
  countLogs,
  logPatterns,
  draftLogQuery,
  queryLogsNative,
  getHealthReport,
  getEntityHealth,
  listStorage,
  storageRescan,
  getShare,
  getStorageForecast,
  proposeRemount,
  getDrift,
  listDriftChecks,
  listSecrets,
  getHostHygiene,
  getHostHousekeeping,
  listHostHygiene,
  hostAccessList,
  hostAccessSet,
  hostAccessDisable,
  hostAccessEnable,
  hostAccessReset,
  modelList,
  modelProviderSet,
  modelProviderRemove,
  modelRoleSet,
  modelLocalOnlySet,
  backupSkipList,
  backupSkipSet,
  backupSkipRemove,
  setStatusNote,
  clearStatusNote,
  listExpiry,
  listCertRenewals,
  listDiscoveredDevices,
  expirySetWindows,
  gatewayUpstreamsList,
  gatewayUpstreamSet,
  gatewayUpstreamDisable,
  gatewayUpstreamEnable,
  gatewayUpstreamReset,
  listDrills,
  listDeploys,
  listRoutes,
  listDnsRecords,
  vmPreview,
  listVmProposals,
  listImageUpdates,
  queryAudit,
  verifyAudit,
  askQuestion,
  getAnswer,
  getAnswerFreshness,
  listConversations,
  getConversation,
  searchEngine,
  fetchEngineItem,
  listServices,
  getService,
  getCoverage,
  updateService,
  listTimeline,
  getDependencies,
  getBlastRadius,
  getKnowledgeGraph,
  show,
  inboxList,
  inboxItem,
  inboxSnooze,
  inboxDismiss,
  inboxUndo,
  listAlertGroups,
  getAlertGroup,
  listDetectors,
  getDetectorBaseline,
  listIncidents,
  getIncident,
  incidentDeclare,
  incidentAcknowledge,
  incidentNoteAdd,
  incidentNoteRemove,
  incidentMembersSet,
  incidentPlanLink,
  incidentResolve,
  incidentReopen,
  incidentDelete,
  postmortemEdit,
  postmortemFile,
  postmortemUnfile,
  findRunbook,
  getDocument,
  reportHypothesis,
  startInvestigation,
  scheduleList,
  scheduleRuns,
  scheduleCreate,
  scheduleUpdate,
  schedulePause,
  scheduleResume,
  scheduleDelete,
  scheduleRunNow,
  knowledgeCaptureLesson,
  knowledgeCaptureDecision,
  knowledgeUndoCapture,
  forgeOpenRunbookChange,
  forgeOpenFixPr,
  inboxOpenResearch,
  vmPropose,
  imageOpenBumpPr,
  ...uiOperations,
  ...runbookOperations,
  ...docsOperations,
  ...wikiOperations,
  ...auditExportOperations,
  ...knowledgeOperations,
  ...memoryOperations,
]);
