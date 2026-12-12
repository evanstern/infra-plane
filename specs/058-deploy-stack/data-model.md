# Data model: spec 058

- **StackTarget**: `{ kind: "stack", host, stack, revision, previousRevision: string | null }`.
- **Preview**: `{ kind: "compose-diff" | "check-diff" | "dry-run", ok: boolean, text: string,
  error: string | null, truncated: boolean }` (text redacted; max 200 KB).
- **Plan** (extended): `previews?: Preview[]` for stack plans.
- **RunnerEvent**: `{ seq, at, kind: "task-start" | "ok" | "changed" | "failed" | "skipped" |
  "line", text }` (redacted).
- **DeployRecord** (`deploy`): `{ id, host, stack, revision, previousRevision, runnerId, kind:
  "deploy" | "rollback", outcome: "running" | "succeeded" | "failed", planId, actor, startedAt,
  finishedAt, eventCount, lastEvents: RunnerEvent[] (max 20) }`.
- **RunnerConfig**: `{ id, kind: "ansible" | "compose" | "script" | "fake", stacks: glob[],
  command: string[], args?, env?: string[] (allowlist), previews?, deadlineSec?, keyFile?,
  tokenEnv?, redact?: regex[] }`.
