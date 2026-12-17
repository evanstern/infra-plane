// The registry of evidence bodies (spec 034 D1): an optional body per item kind, shown under the
// evidence rows (a chart, a diff, grouped events). A kind without one shows rows only. A feature
// slice registers its body with one call; neither the Inbox page nor the evidence view changes.
import type { ComponentType } from "react";
import { ScheduleFailedBody } from "~/components/schedules/failed-run-body";
import type { InboxItem } from "~/lib/api";
import { AlertGroupBody } from "./alert-group-body";
import { CheckHistoryBody } from "./check-history-body";
import { DeployFailedBody } from "./deploy-failed-body";
import { DeviceUnknownBody } from "./device-unknown-body";
import { DriftBody } from "./drift-body";
import { DrillLeftoverBody } from "./drill-leftover-body";
import { EngineUnreachableBody } from "./engine-unreachable-body";
import { HygieneBody } from "./hygiene-body";
import { IacDriftedBody } from "./iac-drifted-body";
import { ImageUpdateBody } from "./image-update-body";
import { IncidentOpenBody } from "./incident-body";
import { MemoryExpiringBody, MemoryProposedBody } from "./memory-body";
import { NetworkOutOfSyncBody } from "./network-body";
import { ResearchOpenBody } from "./research-open-body";
import { SecretBody } from "./secret-body";
import { StorageWillFillBody } from "./storage-will-fill-body";
import { VmProposalBody } from "./vm-proposal-body";

export type EvidenceBody = ComponentType<{ item: InboxItem }>;

const bodies = new Map<string, EvidenceBody>();

/** Registers the body for a kind id. Passing null removes it. */
export function registerEvidenceBody(kind: string, body: EvidenceBody | null): void {
  if (body === null) bodies.delete(kind);
  else bodies.set(kind, body);
}

export function evidenceBodyFor(kind: string): EvidenceBody | null {
  return bodies.get(kind) ?? null;
}

// Kinds that ship their own body register it here, at module load (spec 047 D8).
registerEvidenceBody("schedule.failed", ScheduleFailedBody);
// The check kinds of spec 045 show the check's recent results.
registerEvidenceBody("check.down", CheckHistoryBody);
registerEvidenceBody("check.silent", CheckHistoryBody);
// Storage that will fill shows its capacity chart with the forecast (spec 060).
registerEvidenceBody("storage.will-fill", StorageWillFillBody);

// The drift kind of spec 056 shows the stack's declared and running images side by side.
registerEvidenceBody("drift.detected", DriftBody);
// Alert groups (spec 059) list their alerts and last pushes.
registerEvidenceBody("alert.group", AlertGroupBody);
// The hygiene kind of spec 048 shows the host's pending updates and reboot reason.
registerEvidenceBody("hygiene.attention", HygieneBody);
// The drill kind of spec 049 names the target left behind and the plan whose teardown failed.
registerEvidenceBody("drill.leftover", DrillLeftoverBody);

// A research item of spec 072 shows the question, the sources searched and why it abstained.
registerEvidenceBody("research.open", ResearchOpenBody);
// The secret kind of spec 057 shows the secret's rule, age and the stacks that reference it.
registerEvidenceBody("secret.rotation-overdue", SecretBody);
// The deploy kind of spec 058 shows the failed deploy's revisions and the runner's last events.
registerEvidenceBody("deploy.failed", DeployFailedBody);
// The network kind of spec 074 lists the routes or records that differ from the repository.
registerEvidenceBody("network.out-of-sync", NetworkOutOfSyncBody);
// The IaC kind of spec 073 lists the workspace's resources that differ (names only, no values).
registerEvidenceBody("iac.drifted", IacDriftedBody);
// An open incident of spec 066 shows the chart of the first member that has one.
registerEvidenceBody("incident.open", IncidentOpenBody);
// The VM proposal kind of spec 076 shows the proposal, its pull request and the plan as proposed.
registerEvidenceBody("vm.proposal", VmProposalBody);
// The image update kind of spec 075 shows the tags, stacks, the model's summary and the pull request.
registerEvidenceBody("image.update", ImageUpdateBody);
// The engine kind of spec 085 says what an unreachable engine means for answers.
registerEvidenceBody("engine.unreachable", EngineUnreachableBody);
// The device kind of spec 129 shows what discovery knows about the device, with Adopt and Ignore.
registerEvidenceBody("device.unknown", DeviceUnknownBody);
// The memory kinds of spec 179 show the note and its Accept, Drop and Open, or Renew per note.
registerEvidenceBody("memory.proposed", MemoryProposedBody);
registerEvidenceBody("memory.expiring", MemoryExpiringBody);
