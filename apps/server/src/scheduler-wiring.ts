// The scheduler's wiring (spec 047): the sources `sources.check` probes, and the service over the
// job registry. Names are words only ("hypervisor", "backups", "knowledge", "records"), never a
// URL, so a run's detail rows hold nothing site-specific.
import {
  type BackupService,
  createJobRegistry,
  createSchedulerService,
  createSnapshotsProposeCleanupJob,
  type Gate,
  type HypervisorPort,
  JOB_KINDS,
  type JobKind,
  type JobServices,
  type KeepRule,
  type RecordStorePort,
  type SchedulerService,
  type SourceProbe,
} from "@infra-plane/core";
import type { QaProbes } from "./qa-wiring.js";

export interface SchedulerWiringDeps {
  readonly store: RecordStorePort;
  readonly hypervisor: HypervisorPort;
  /** The gate `snapshots.propose-cleanup` proposes its plans through (spec 050). */
  readonly gate: Pick<Gate, "planChange" | "listPlans">;
  /** The keep rule of safety snapshots (IP_SAFETY_SNAPSHOT_KEEP, IP_SAFETY_SNAPSHOT_MAX_AGE_DAYS). */
  readonly safetyRule: KeepRule;
  readonly backups: Pick<BackupService, "refreshNow" | "state">;
  readonly probes: QaProbes;
  readonly clock: () => Date;
  readonly timeZone: string;
  /** What `digest.weekly` writes through (spec 054); absent: that job kind fails its run. */
  readonly jobServices?: JobServices;
  /** The `hygiene.collect` job kind; present only when host hygiene is configured (spec 048). */
  readonly hygieneJob?: JobKind;
  /** The `expiry.collect` job kind; present only when an expiry source is configured (spec 065). */
  readonly expiryJob?: JobKind;
  /** The `drill.propose` job kind; present only when restore drills are configured (spec 049). */
  readonly drillJob?: JobKind;
  /** The `network.read` job kind; present only when a proxy or DNS instance is configured (spec 074). */
  readonly networkJob?: JobKind;
  /** The `retrospective.weekly` job kind; present when a retrospective miner is enabled (spec 177). */
  readonly retroJob?: JobKind;
  /** The `incident.draft` job kind (spec 066). */
  readonly incidentJob?: JobKind;
  /** The `image-updates.read` job kind; present when an image-update source is configured (spec 075). */
  readonly imageUpdatesJob?: JobKind;
  /** The `drift.check` job kind; present when a desired-state source or an IaC workspace is configured (spec 073). */
  readonly driftCheckJob?: JobKind;
  /** The `credentials.revoke-retry` job kind; present only while a credential broker mints (spec 115). */
  readonly credentialsJob?: JobKind;
  /** The `vm-proposals.read` job kind; present when a provisioning profile is configured (spec 076). */
  readonly provisioningJob?: JobKind;
}

/** The probes of the sources this deployment has, reusing the readiness and quiet-panel checks. */
export const buildSourceProbes = (
  d: Pick<SchedulerWiringDeps, "store" | "hypervisor" | "backups" | "probes">,
): SourceProbe[] => [
  {
    name: "hypervisor",
    probe: async () => {
      await d.hypervisor.listNodes();
    },
  },
  {
    name: "backups",
    probe: async () => {
      await d.backups.refreshNow();
      if (d.backups.state().sources.some((s) => s.error !== null)) {
        throw new Error("a backup source did not answer");
      }
    },
  },
  ...(d.probes.akashic
    ? [
        {
          name: "knowledge",
          probe: (deadline: Date) => d.probes.akashic?.(deadline) as Promise<unknown>,
        },
      ]
    : []),
  {
    name: "records",
    probe: async () => {
      if (!(await d.store.ping())) throw new Error("the record store did not answer");
    },
  },
];

export const buildScheduler = (d: SchedulerWiringDeps): SchedulerService =>
  createSchedulerService({
    store: d.store,
    clock: d.clock,
    timeZone: d.timeZone,
    jobs: createJobRegistry({
      kinds: [
        ...JOB_KINDS,
        // Always offered: a hypervisor is always configured (spec 050 D5).
        createSnapshotsProposeCleanupJob({
          gate: d.gate,
          hypervisor: d.hypervisor,
          rule: d.safetyRule,
        }),
        ...(d.hygieneJob ? [d.hygieneJob] : []),
        ...(d.expiryJob ? [d.expiryJob] : []),
        ...(d.drillJob ? [d.drillJob] : []),
        ...(d.networkJob ? [d.networkJob] : []),
        ...(d.driftCheckJob ? [d.driftCheckJob] : []),
        ...(d.incidentJob ? [d.incidentJob] : []),
        ...(d.retroJob ? [d.retroJob] : []),
        ...(d.provisioningJob ? [d.provisioningJob] : []),
        ...(d.imageUpdatesJob ? [d.imageUpdatesJob] : []),
        ...(d.credentialsJob ? [d.credentialsJob] : []),
      ],
      sources: buildSourceProbes(d),
      ...(d.jobServices ? { services: d.jobServices } : {}),
    }),
  });
