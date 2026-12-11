import type { BackupSubjectData } from "~/components/backup-subject";
import { ApiError, getBackupCapabilities, getBackupSubject, loadSignedIn } from "~/lib/api";

/** Loads one backup subject for its report page or its VM's Backups tab. */
export function loadBackupSubject(key: string) {
  return loadSignedIn(async (): Promise<BackupSubjectData & { missing: boolean }> => {
    try {
      const [detail, canBackUp] = await Promise.all([
        getBackupSubject(key),
        getBackupCapabilities().then(
          (c) => c.backupsCreate,
          () => false,
        ),
      ]);
      return { key, detail, canBackUp, missing: false };
    } catch (e) {
      // An unknown or malformed key reads as "not found" on the page.
      if (e instanceof ApiError && (e.status === 404 || e.status === 400)) {
        return { key, detail: null, canBackUp: false, missing: true };
      }
      throw e;
    }
  });
}
