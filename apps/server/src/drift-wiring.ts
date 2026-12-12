// Desired-state wiring (spec 056): builds the sources named by the configuration and the drift
// service over them. The core sees only DesiredStatePort. Unset configuration builds nothing and the
// feature is absent everywhere (the routes answer empty, get_drift is left out of every tool set).
import {
  type CatalogService,
  createCatalogDesiredState,
  createDriftService,
  type DesiredStatePort,
  type DriftService,
  type RuntimeInventoryService,
} from "@infra-plane/core";
import { createDemoDesiredState } from "@infra-plane/desired-fake";
import { createIacDirDesiredState } from "@infra-plane/desired-iac-dir";
import type { Config, DesiredStateSourceEntry } from "./config.js";

export interface DriftWiringOptions {
  readonly clock: () => Date;
  /** The runtime inventory for the Running column. Absent: the column is left out. */
  readonly runtime?: RuntimeInventoryService;
  /**
   * The catalog service, as a function because the catalog is built after the drift service (the
   * Inbox reads drift; the catalog's coverage reads the Inbox). Returns undefined until it exists.
   */
  readonly catalog: () => CatalogService | undefined;
}

const portOf = (
  e: DesiredStateSourceEntry,
  options: Pick<DriftWiringOptions, "catalog">,
): DesiredStatePort => {
  if (e.adapter === "iac-dir") {
    return createIacDirDesiredState({
      id: e.id,
      role: e.role,
      root: e.root as string,
      patterns: e.patterns as readonly string[],
      ...(e.hosts !== undefined ? { hosts: e.hosts } : {}),
      ...(e.host !== undefined ? { host: e.host } : {}),
    });
  }
  if (e.adapter === "catalog") {
    return createCatalogDesiredState({ id: e.id, role: e.role, catalog: options.catalog });
  }
  return createDemoDesiredState(e.id);
};

/** The desired-state ports for the configuration; empty when none is configured. */
export const buildDesiredPorts = (
  config: Config,
  options: Pick<DriftWiringOptions, "catalog">,
): DesiredStatePort[] => {
  const dc = config.desiredState;
  if (dc === null) return [];
  return dc.source === "fake"
    ? [createDemoDesiredState()]
    : dc.sources.map((e) => portOf(e, options));
};

/** The drift service for the configuration, or null when no desired-state source is configured. */
export const buildDrift = (config: Config, options: DriftWiringOptions): DriftService | null => {
  if (config.desiredState === null) return null;
  return createDriftService({
    sources: buildDesiredPorts(config, options),
    ...(options.runtime ? { runtime: options.runtime } : {}),
    catalog: options.catalog,
    clock: options.clock,
  });
};
