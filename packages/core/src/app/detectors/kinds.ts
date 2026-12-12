// The detector kind registry (spec 059, FR-006, research R6). A kind is one module: its config
// schema, its public parameters and `evaluate`. The detector service knows no kind by name, so a
// later card (TASK-67: log quiet) adds a kind by writing one module and listing it here.
import type {
  DetectorConfig,
  DetectorKindName,
  DetectorState,
  ExpiryReportView,
} from "@infra-plane/contracts";
import type { z } from "zod";
import { activityKind } from "./kinds/activity.js";
import { expiryKind } from "./kinds/expiry.js";
import { freshnessKind } from "./kinds/freshness.js";
import { heartbeatKind } from "./kinds/heartbeat.js";

export interface DetectorResult {
  readonly state: DetectorState;
  /** Plain words: why the detector is in this state. Never a secret. */
  readonly reason: string;
  /** When the state began; null when it is not known. */
  readonly since: Date | null;
}

/** One reading of the load of a subject, kept in memory by the detector service. */
export interface CpuSample {
  readonly at: Date;
  /** Null when the metrics source did not report it. */
  readonly pct: number | null;
}

/** What `evaluate` may ask for. Everything is read in place; nothing is stored by a kind. */
export interface DetectorDeps {
  readonly now: Date;
  /** When the detector service started: the age of a detector that has never been seen. */
  readonly startedAt: Date;
  /** The last heartbeat of a detector, or null when it never pinged. */
  lastPing(detector: string): Promise<Date | null>;
  /** Samples of a subject key (see `activitySubjectOf`), oldest first. */
  samples(subjectKey: string): readonly CpuSample[];
  /** Whether the runtime says the workload behind a subject is running. */
  workloadState(subjectKey: string): "running" | "not-running" | "unknown";
  /** The expiry report (spec 065); null when no expiry source is configured. */
  expiry(): Promise<ExpiryReportView | null>;
  /** The newest Timeline event of a kind for an entity. `unreachable`: a source could not be read. */
  newestEvent(kind: string, entity: string): Promise<{ at: Date | null; unreachable: boolean }>;
}

export interface DetectorKind<K extends DetectorKindName = DetectorKindName> {
  readonly kind: K;
  readonly schema: z.ZodType<Extract<DetectorConfig, { kind: K }>>;
  /** The declared parameters as served, without name, kind and entity. */
  params(config: Extract<DetectorConfig, { kind: K }>): Record<string, unknown>;
  evaluate(
    config: Extract<DetectorConfig, { kind: K }>,
    deps: DetectorDeps,
  ): Promise<DetectorResult>;
}

type Registry = { readonly [K in DetectorKindName]: DetectorKind<K> };

export const DETECTOR_KINDS: Registry = {
  heartbeat: heartbeatKind,
  activity: activityKind,
  freshness: freshnessKind,
  expiry: expiryKind,
};

export const detectorKindOf = (config: DetectorConfig): DetectorKind =>
  DETECTOR_KINDS[config.kind] as unknown as DetectorKind;
