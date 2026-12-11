// Backup wiring (spec 030, T030): builds the backup sources named by the configuration and the
// BackupService over them. The hypervisor source is always on; the archive source only when
// IP_BACKUP_ARCHIVE_DIR is set. The core sees only the BackupSourcePort.
import { createArchiveBackupSource } from "@infra-plane/backup-archive";
import { createHypervisorBackupSource } from "@infra-plane/backup-hypervisor";
import {
  type BackupService,
  type BackupSourcePort,
  createBackupService,
  type HypervisorPort,
  type InventoryService,
  type RecordStorePort,
} from "@infra-plane/core";
import type { Config } from "./config.js";

export const HYPERVISOR_BACKUP_SOURCE = "hypervisor";
export const ARCHIVE_BACKUP_SOURCE = "archive";

export const buildBackupSources = (
  config: Config,
  hypervisor: HypervisorPort,
  clock: () => Date,
): BackupSourcePort[] => {
  const sources: BackupSourcePort[] = [
    createHypervisorBackupSource(hypervisor, { name: HYPERVISOR_BACKUP_SOURCE, clock }),
  ];
  if (config.backup.archiveDir !== null) {
    sources.push(
      createArchiveBackupSource({
        name: ARCHIVE_BACKUP_SOURCE,
        root: config.backup.archiveDir,
        verifyBytesPerPass: config.backup.verifyBytes,
        clock,
      }),
    );
  }
  return sources;
};

export const buildBackupService = (deps: {
  readonly config: Config;
  readonly store: RecordStorePort;
  readonly hypervisor: HypervisorPort;
  readonly inventory: InventoryService;
  readonly clock: () => Date;
  /** Tests inject their own sources; production builds them from the configuration. */
  readonly sources?: readonly BackupSourcePort[];
}): BackupService =>
  createBackupService({
    sources: deps.sources ?? buildBackupSources(deps.config, deps.hypervisor, deps.clock),
    inventory: deps.inventory,
    subjectsConfig: deps.config.backup.subjectsConfig,
    store: deps.store,
    clock: deps.clock,
    refreshSec: deps.config.backup.refreshSec,
    proofMaxAgeDays: deps.config.backup.proofMaxAgeDays,
  });
