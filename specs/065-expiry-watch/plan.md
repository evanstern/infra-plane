# Implementation Plan: Expiry watch

**Spec**: [spec.md](spec.md). Task TASK-41, spec 065, ADR-0044.

## Patterns to follow

- **Port and several adapters/instances:** `packages/core/src/ports/` storage port and
  `packages/storage-fake`, `packages/storage-synology` (spec 060), config in
  `apps/server/src/config.ts` (`IP_STORAGE_FILE`) and `apps/server/src/storage-wiring.ts`.
  New packages: `packages/expiry-fake`, `packages/expiry-tls`, `packages/expiry-rdap`,
  `packages/expiry-tailscale`.
- **Readings as records, collect job:** `packages/core/src/app/hygiene/*` (host-facts records and
  the `hygiene.collect` job kind) and the scheduler job registry (spec 047).
- **Inbox kinds:** `packages/core/src/app/inbox/kinds/storage-will-fill.ts`, `check-down.ts`.
- **Detector kind:** `packages/core/src/app/detectors/kinds.ts` and `kinds/freshness.ts`.
- **Layered settings (D7):** the host-access records and ADR-0043 (spec 064),
  `apps/web/app/components/settings/host-access-section.tsx`.
- **Report and Health section:** `apps/web/app/routes/estate.reports.storage.tsx`,
  `apps/web/app/lib/sections.ts` (available flag), the hygiene section on the Health tab.
- **States:** the Expiry family rows in `docs/design/design-system/additions-proposal.md` §1.2;
  `expired` on danger is already allowed (TASK-101). Run `node scripts/check-tokens.mjs`.
- **Operations and goldens:** `packages/core/src/app/operations/`, `tool-sets.ts`, MCP goldens
  in `apps/server/test/fixtures/` (`UPDATE_GOLDEN=1`, then biome format).
- **Demo:** `deploy/compose.demo.yaml` gets `IP_EXPIRY: fake` and control port 9507.

## Rules

- Public repo: fixtures use `example.internal` and made-up tailnets; no real names.
- No live network calls in tests: TLS against a local test server with generated certificates,
  RDAP and Tailscale against recorded fixtures.
- Never hand-edit `backlog/`.
