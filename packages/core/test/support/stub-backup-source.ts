// In-test BackupSourcePort. Core tests cannot import the backup adapter packages.

import type { BackupSourcePort, SourceBackup, SubjectKey } from "../../src/ports/backup-source.js";
import { PortError } from "../../src/ports/errors.js";

export interface StubBackupSource extends BackupSourcePort {
  backups: SourceBackup[];
  /** While true, listBackups throws Unreachable. */
  down: boolean;
  reads: number;
}

export const sourceBackup = (
  id: string,
  subject: SubjectKey,
  at: Date,
  over: Partial<SourceBackup> = {},
): SourceBackup => ({
  id,
  subject,
  at,
  outcome: "ok",
  sizeBytes: 100,
  verification: { state: "unverified", reason: null, checkedAt: null },
  ...over,
});

export const createStubBackupSource = (
  name: string,
  kind: "hypervisor" | "archive" = "hypervisor",
): StubBackupSource => {
  const src: StubBackupSource = {
    name,
    kind,
    backups: [],
    down: false,
    reads: 0,
    capabilities: () => ({ verification: "none", reportsFailedRuns: false }),
    listBackups: async () => {
      src.reads++;
      if (src.down) throw new PortError("Unreachable", `${name} cannot be read`);
      return src.backups.map((b) => ({ ...b }));
    },
  };
  return src;
};
