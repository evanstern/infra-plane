# Plan 154

- Contracts: `packages/contracts/src/runbooks.ts` (run approval schema, request body, run view field),
  `packages/contracts/src/plans.ts` (`APPROVAL_VIA` += "runbook-run", optional `runApprovalId`), audit kind.
- Core: `packages/core/src/app/runbooks/service.ts` (approveRun, covered-step path in runStep, end on failure,
  lapse), gate approve with via runbook-run (`packages/core/src/app/gate.ts`), fingerprint from
  `gate-host-command.ts`; operations `packages/core/src/app/operations/runbooks.ts`; authz resources if needed.
- Stores: the run record is stored as today (check store-memory and store-postgres handle the new field; add a
  migration only if the run record has fixed columns).
- API: `apps/api/src/api/runbooks.ts` route.
- Web: `apps/web/app/lib/runbooks.ts`, `runbook-page.tsx`, start block, band, step fine print; plan pages' via words.
- Demo fakes: a runbook with two command cells if none (packages/source-fake/src/demo.ts).
- Docs as in the spec.
