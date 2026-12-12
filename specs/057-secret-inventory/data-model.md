# Data model: spec 057

- **SecretRef**: `{ sourceId, host, stack, unit: string | null, name, via: "env" | "env-file" |
  "compose-secret" | "mount", inlineValue: boolean }`.
- **SecretMeta**: `{ sourceId, name, folder: string | null, createdAt: string | null, revisedAt:
  string | null }`.
- **SecretRow**: `{ key, name, entry: SecretMeta | null, refs: SecretRef[], ageDays: number | null,
  rule: { match, rotateEveryDays, runbook } | null, state, findings: ("inline-value")[] }`.
- **SecretInventory**: `{ rows: SecretRow[], sources: SourceStatus[], readAt }`.
- State: `fresh | due | overdue | unmanaged | no-rule | unknown`.
No schema anywhere carries a value; all are strict objects.
