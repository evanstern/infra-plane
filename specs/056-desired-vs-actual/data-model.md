# Data model: spec 056

- **DeclaredUnit**: `{ name, image: string | null, file: string, line: number | null }`.
- **DeclaredStack**: `{ sourceId, host, stack, units: DeclaredUnit[], file: string | null }`.
- **SourceStatus**: `{ id, adapter, role: "declared" | "on-host", ok: boolean, error: string | null,
  readAt }`.
- **DriftFinding**: `{ kind: "undeclared" | "not-running" | "image-differs" | "unit-missing" |
  "unit-extra" | "host-differs" | "on-host-differs" | "conflicting-declarations" |
  "unresolved-variable", unit: string | null, declared: string | null, actual: string | null,
  sourceId: string | null }`.
- **StackDrift**: `{ host, stack, declared: DriftState, onHost: DriftState | null, running:
  DriftState | null, findings: DriftFinding[] }`, `DriftState` = `in-sync | drifted | missing | unknown`.
- **DriftReport**: `{ stacks: StackDrift[], sources: SourceStatus[], readAt }`.
- **FactDisagreement**: `{ service, fact: "placement" | "image", stated, live }`.
- **Workload** (runtime, extended): optional `unit: string | null`.
