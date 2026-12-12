# Implementation Plan: Restore drills, database and app checks

**Spec**: [spec.md](spec.md). Task TASK-105, spec 067.

## Where the code goes

- `packages/core/src/ports/drill-target.ts`: add `exec` to `DrillCapabilities`, the new
  `DrillCheck` variants (`command`, `http`, `database`) with `required`, `retrySec`,
  `timeoutSec`, `runAs` and `secret`, and a resolved-secret input for `probe` that never
  appears in the frozen check.
- `packages/core/src/app/drills/`: the database driver registry (`postgres`, `mysql`,
  `sqlite`), the http client fallback (curl, then wget), argv and env builders, output parsers,
  and the result-to-detail and evidence rules (D7). Adapters call these, so the drivers are
  shared and vendor-neutral.
- Proof outcome: a failed advisory check does not fail the proof (D6).
- `packages/contracts/src/drills.ts`: the `IP_DRILLS_FILE` schema with `checks`, the URL host
  rule, and the API and tool shapes.
- `packages/drill-proxmox`: guest-agent `exec` (`input-data` unused; env passed in the exec
  call) and `exec-status` polling, with recorded fixtures.
- `packages/drill-fake`: scripted exec results per subject and check, covering pass, fail,
  missing client, slow service (passes on retry) and no agent.
- Apply path: resolve `secret.env` at apply time from the process environment; unset means
  that check fails without running.
- `apps/server`: config load and startup refusals (no `exec`, bad URL host); the demo
  `deploy/demo/drills.json` gains the three checks (FR-009).
- `apps/web`: the Drills section's declared-checks list, the plan preview lines and the proof
  checks list for the new kinds.
- Docs: ADR-0046, the ADR index row, and `docs/restore-drills.md` sections (FR-008).

## Tests

- Contract tests for the port's exec capability (fake and Proxmox fixtures).
- Driver tests: argv and env per engine, output parsing, row-count and first-value rules.
- Secret test: run a drill with a secret through the apply path and grep every record, audit
  entry, log line and evidence string for the value (SC-002).
- Config tests for each refusal (SC-004).
- Web tests for the three views, and the existing `e2e/drills.spec.ts` extended to assert the
  new checks in the demo.
