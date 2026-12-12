# Data model

- **drift-check record**: `id`, `startedAt`, `finishedAt`, `outcome` (succeeded|failed),
  `scheduleRunId|null`, `stacks[]` {`key` host/stack, `stack` (spec 056 three-way states),
  `config` {state: in-sync|drifted|not-checked|failed, `reason|null`, `diff|null` (≤64 KiB,
  redacted), `revision|null`}, `skipped|null` ("deploying")}, `workspaces[]` {`id`, `state`
  in-sync|drifted|failed, `errorWord|null`, `resources[]` {`addr`, `action`, `attributes[]` names,
  `sensitive` bool}}, `reconcile[]` {`stack`, `planId|null`, `reason`}.
- **reconcile-setting record**: `stack` key, `enabled` bool, `setBy`, `setAt`.
- **IaC workspace config**: `id`, `adapter` terraform|fake, `root`, `binary` (default
  `terraform`), `varFiles[]`, `env[]` names, `timeoutSec` (default 300).
- Error words: `timeout`, `not-installed`, `exit-error`, `unparseable`, `unreachable`.
