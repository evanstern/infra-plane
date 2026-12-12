import type { BackupJobView } from "@infra-plane/contracts";

/** One line per scheduled job that lists a subject: id, schedule, storage, retention, enabled. */
export function BackupJobList({ jobs }: { jobs: readonly BackupJobView[] }) {
  return (
    <ul data-slot="backup-jobs" className="space-y-1">
      {jobs.map((j) => (
        <li key={`${j.sourceName}:${j.id}`} data-enabled={j.enabled ? "true" : "false"}>
          <span className="mono text-sm">{j.id}</span>{" "}
          <span className={j.enabled ? undefined : "text-fg-muted"}>{j.schedule}</span>
          {j.enabled ? null : <span className="text-sm text-fg-muted"> (disabled)</span>}
          <span className="block text-sm text-fg-muted">
            {[
              j.storage === null ? null : `to ${j.storage}`,
              j.retention === null ? null : j.retention,
              j.selection === "all" ? "all guests" : null,
            ]
              .filter((p) => p !== null)
              .join(" · ")}
          </span>
        </li>
      ))}
    </ul>
  );
}
