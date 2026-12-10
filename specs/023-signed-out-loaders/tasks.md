# Tasks: Signed-out visitors see the sign-in card, not a 401 error

**Input**: `specs/023-signed-out-loaders/` (spec.md, plan.md)

**Tests**: written first and run red. E2E by the orchestrator.

## Phase 1: Reproduce

- [x] T001 Add `e2e/signed-out.spec.ts` per plan.md; run it red against the demo stack built from `origin/main`

## Phase 2: Signed-out marker and shared card (US1, US2)

- [x] T002 [US2] Add failing `loadSignedIn` tests in `apps/web/test/signed-out.test.tsx`
- [x] T003 [US2] Add `SIGNED_OUT`, `isSignedOut` and `loadSignedIn` to `apps/web/app/lib/api.ts`; T002 passes
- [x] T004 [US1] Extract `SignInCard` to `apps/web/app/components/sign-in-card.tsx`; use it in `root.tsx`
- [x] T005 [US2] Add failing render tests: each of the six routes renders `SignInCard` for `SIGNED_OUT`
- [x] T006 [US1] Wrap the six `clientLoader`s in `loadSignedIn` and split each default export per plan.md; T005 passes
- [x] T007 Run `pnpm check` and `bash scripts/check-denylist.sh`

## Phase 3: Verify (orchestrator)

- [x] T008 Rebuild the demo stack from this branch; `e2e/signed-out.spec.ts` and the full e2e suite pass

## Dependencies

- T001 before T006: the red run is the reproduction evidence.
- One dispatch: phases 1 and 2. The orchestrator reproduced the bug by hand first (browser, no cookie).
