// The Inbox kind registry's types (spec 034 D1). A kind turns facts the core already holds into
// inbox items; the Inbox service walks the registered kinds and knows none of them by name.
import type {
  DeployRecordView,
  DeviceView,
  DriftCheckView,
  DriftReport,
  EngineUnreachable,
  ExpiryReportView,
  ForecastDetail,
  HealthReportView,
  HygieneReportView,
  ImageUpdateView,
  MemoryNote,
  SandboxView,
  SecretInventory,
  StorageSubject,
  VmProposalView,
} from "@infra-plane/contracts";
import type { InboxGroup, InboxItem } from "../../domain/inbox.js";
import type { PlanRecord } from "../../domain/plan.js";
import type { RecordStorePort } from "../../ports/record-store.js";
import type { AgentRunRecord } from "../agent-runs/runs.js";
import type { BackupState } from "../backups.js";
import type { DrillLeftover } from "../drills/service.js";
import type { InventorySnapshot } from "../inventory.js";
import type { InstanceDrift } from "../network/service.js";

/** A storage subject with its forecast, for `storage.will-fill` (spec 060). */
export interface StorageFact {
  readonly subject: StorageSubject;
  readonly forecast: ForecastDetail;
  /** The subject's instance could not be read at the last poll; the numbers are its last good ones. */
  readonly stale: boolean;
}

/** What a kind reads: the state of the built services at one moment. */
export interface CollectContext {
  readonly now: Date;
  /** Plans whose effective status is pending. */
  readonly pendingPlans: readonly PlanRecord[];
  /** Plans whose effective status is approved and that nothing has applied (spec 149). */
  readonly approvedPlans?: readonly PlanRecord[];
  readonly backups: BackupState;
  readonly inventory: InventorySnapshot;
  /** Agent runs held in input-required (spec 052); absent when no run service is wired. */
  readonly waitingRuns?: readonly AgentRunRecord[];
  /** The health report (spec 045); absent when no health service exists. */
  readonly health?: HealthReportView;
  /** Storage subjects that are filling or full, with their forecasts; absent without storage. */
  readonly storage?: readonly StorageFact[];
  /** The drift report (spec 056); absent when no desired-state source is configured. */
  readonly drift?: DriftReport;
  /**
   * The latest scheduled drift check that succeeded (spec 073); absent when none has run or the
   * check is not configured. `drift.detected` adds its config evidence and `iac.drifted` stands on it.
   */
  readonly driftCheck?: DriftCheckView;
  /** The secret inventory (spec 057); absent when no secret source is configured. */
  readonly secrets?: SecretInventory;
  /** The host hygiene report (spec 048); absent when no hygiene source is configured. */
  readonly hygiene?: HygieneReportView;
  /** The expiry report (spec 065); absent when no expiry source is configured. */
  readonly expiry?: ExpiryReportView;
  /** Throwaway drill targets left behind (spec 049); absent when drills are not configured. */
  readonly drillLeftovers?: readonly DrillLeftover[];
  /** Restore drills are configured (spec 049): the unproven item then offers "Plan a drill". */
  readonly drillsConfigured?: boolean;
  /** Archive drills are configured (spec 082): an unproven service then offers "Plan a drill". */
  readonly drillArchiveConfigured?: boolean;
  /** Stacks whose latest deploy failed (spec 058); absent when deploys are not configured. */
  readonly failedDeploys?: readonly DeployRecordView[];
  /** Proxy and DNS instances out of sync with the repository (spec 074); absent without a network service. */
  readonly networkDrift?: readonly InstanceDrift[];
  /**
   * How long a critical alert group stays open before its item offers "Declare incident" (spec 066
   * D3). Absent: the 15 minute default.
   */
  readonly incidentSuggestAfterMs?: number;
  /** VM proposals (spec 076); absent without a provisioning service. */
  readonly vmProposals?: readonly VmProposalView[];
  /** Image updates in the Inbox (spec 075); absent when no image-update source is configured. */
  readonly imageUpdates?: readonly ImageUpdateView[];
  /** Image updates a pending `stack.deploy` plan carries, by plan id (spec 075, SPEC 3.2). */
  readonly imageUpdatesByPlan?: ReadonlyMap<string, readonly ImageUpdateView[]>;
  /** Context engines whose state is `unreachable`, with the streak facts (spec 085); absent without engines. */
  readonly engines?: readonly (EngineUnreachable & { readonly name: string })[];
  /** Discovered devices (spec 129); absent when discovery is not configured. */
  readonly devices?: readonly DeviceView[];
  /** Sandboxes the adapter could not close (spec 181); absent when no sandbox is configured. */
  readonly sandboxStuck?: readonly SandboxView[];
  /**
   * The memory wiki's pending notes and the accepted notes about to expire (spec 179); absent
   * while IP_MEMORY is unset, so no memory item exists.
   */
  readonly memory?: {
    readonly pending: readonly MemoryNote[];
    readonly expiring: readonly MemoryNote[];
  };
  /** For a kind that needs more than the above (later slices). */
  readonly store?: RecordStorePort;
}

export interface InboxKind {
  /** Stable id; items are `<id>:<subject>`. */
  readonly id: string;
  /** The rank group of every item of this kind (D6: fixed by the kind). */
  readonly group: InboxGroup;
  /** One item per decision. Items must carry `kind === id` and `group === group`. */
  collect(ctx: CollectContext): readonly InboxItem[] | Promise<readonly InboxItem[]>;
}
