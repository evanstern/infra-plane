# Deviations: spec 109 (TASK-109)

- **D1.** The Inbox reaction reuses the `backup.behind` kind (overdue, size drop, and now not
  scheduled; one action: open the Backups tab) instead of adding a kind, so the kind registry and
  its tests keep their shape.
- **D2.** Wire fields `jobs` (subject view) and `schedules` (source view) are optional on the wire
  and read as none and false when absent; the core types always set them. This keeps older payloads
  and fixtures valid.
- **D3.** Selection `other` covers a job that selects nothing the adapter knows; a node-limited job
  keeps only guests whose node the cluster lists.
