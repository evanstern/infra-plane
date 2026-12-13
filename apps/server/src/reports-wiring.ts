// The weekly digest's wiring (spec 054): the timeline every surface reads, the report service over
// the services a digest gathers from, and the late binding that lets a scheduler built before the
// app (start-up builds it to recover and tick) still run `digest.weekly`.
import {
  type AgentRunService,
  type BackupService,
  type ContextEngineService,
  type CoverageService,
  createAgentKeyService,
  createAlertEventSource,
  createAuditEventSource,
  createBackupEventSource,
  createDeployEventSource,
  createDiscoveryEventSource,
  createEngineEventSource,
  createImageUpdatesEventSource,
  createIncidentEventSource,
  createIncidentGrouper,
  createNetworkEventSource,
  createProvisioningEventSource,
  createReportEventSource,
  createReportService,
  createScheduleEventSource,
  createTimelineService,
  type DeployService,
  type Gate,
  type HealthService,
  type ImageUpdatesService,
  type JobServices,
  type LlmProviderPort,
  type NetworkService,
  type ProvisioningService,
  type RecordStorePort,
  type ReportService,
  type TimelineService,
} from "@infra-plane/core";
import type { Config } from "./config.js";

/** The change timeline over the audit, backup, schedule-run and report sources. */
export const buildTimeline = (
  store: RecordStorePort,
  backups: Pick<BackupService, "runs">,
  alerts = false,
  deploys?: Pick<DeployService, "all">,
  network?: Pick<NetworkService, "history" | "serviceOf">,
  provisioning?: Pick<ProvisioningService, "list" | "listApplies">,
  imageUpdates?: Pick<ImageUpdatesService, "bumps">,
  engines?: Pick<ContextEngineService, "stateChanges">,
  discovery = false,
): TimelineService =>
  createTimelineService({
    sources: [
      createAuditEventSource(store),
      createBackupEventSource(backups as BackupService),
      createScheduleEventSource(store),
      createReportEventSource(store),
      ...(alerts ? [createAlertEventSource(store)] : []),
      ...(deploys ? [createDeployEventSource(deploys)] : []),
      ...(network ? [createNetworkEventSource(network)] : []),
      createIncidentEventSource(store),
      ...(provisioning ? [createProvisioningEventSource(provisioning)] : []),
      ...(imageUpdates ? [createImageUpdatesEventSource(imageUpdates)] : []),
      ...(engines ? [createEngineEventSource(engines)] : []),
      ...(discovery ? [createDiscoveryEventSource(store)] : []),
    ],
    decorate: createIncidentGrouper(store),
    // An agent's row shows its key's label (spec 099 D5); a key no longer listed keeps its id.
    agentLabels: async () =>
      new Map((await createAgentKeyService(store).list()).map((k) => [k.id, k.name])),
  });

/**
 * A label for the digest record; the model name or "fake", never a URL or a key. With a model file
 * (spec 122) it is the draft role's model, which falls back to the answer role's.
 */
export const modelLabel = (
  config: Pick<Config, "llm"> & { readonly models?: Pick<Config["models"], "file"> },
): string | null => {
  const file = config.models?.file;
  if (file) {
    const role = file.roles.draft ?? file.roles.answer;
    if (!role) return null;
    return file.providers[role.provider]?.adapter === "fake" ? "fake" : role.model;
  }
  return config.llm?.kind === "openai"
    ? config.llm.model
    : config.llm?.kind === "fake"
      ? "fake"
      : null;
};

export interface ReportsDeps {
  readonly config: Pick<Config, "llm" | "timeZone"> & {
    readonly models?: Pick<Config["models"], "file">;
  };
  readonly store: RecordStorePort;
  readonly clock: () => Date;
  readonly gate: Gate;
  readonly backups: BackupService;
  readonly timeline: TimelineService;
  readonly runs: AgentRunService;
  readonly health?: HealthService | undefined;
  readonly coverage?: CoverageService | undefined;
  readonly llm: LlmProviderPort | null;
}

export const buildReports = (d: ReportsDeps): ReportService =>
  createReportService({
    store: d.store,
    clock: d.clock,
    timeZone: d.config.timeZone,
    llm: d.llm,
    modelName: modelLabel(d.config),
    sources: {
      timeline: d.timeline,
      gate: d.gate,
      backups: d.backups,
      runs: d.runs,
      ...(d.health ? { health: d.health } : {}),
      ...(d.coverage ? { coverage: d.coverage } : {}),
    },
  });

/** Job services handed to a scheduler before the report service exists; `bind` completes them. */
export interface ReportBinding {
  readonly services: JobServices;
  bind(reports: ReportService): void;
}

export const createReportBinding = (): ReportBinding => {
  let bound: ReportService | undefined;
  return {
    services: {
      writeDigest: async (input) => {
        const write = bound?.jobServices().writeDigest;
        if (!write) throw new Error("reports are not ready");
        return write(input);
      },
    },
    bind: (reports) => {
      bound = reports;
    },
  };
};
