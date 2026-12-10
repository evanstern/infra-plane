# Tasks: Akashic adapter — no credentials in citation links; bounded `list_repos`

**Input**: `specs/013-akashic-url-hardening/` (spec.md, plan.md)

**Tests**: `packages/source-akashic/test/akashic.test.ts`, written first and run red.

## Phase 1: User Story 1 - A citation link never carries a credential (Priority: P1)

- [x] T001 [US1] Add a replay seam in `packages/source-akashic/test/server.ts` to override the `list_repos` payload, default unchanged
- [x] T002 [US1] Add failing tests for a credentialed URL (`user:secret@`, with `.git`, query and fragment), a username-only URL, an unparsable URL and a plain URL, in `packages/source-akashic/test/akashic.test.ts`
- [x] T003 [US1] Rebuild `webBase` on the `URL` parser per plan.md in `packages/source-akashic/src/index.ts`; the tests pass

## Phase 2: User Story 2 - A stalled `list_repos` cannot exhaust a fetch (Priority: P1)

- [x] T004 [US2] Add a replay seam in `packages/source-akashic/test/server.ts` to make only `list_repos` stall or fail
- [x] T005 [US2] Add failing tests: a stalled `list_repos` lets a fetch return the item with `url: null` before its deadline; a failure is not retried within 30 s and is retried after; concurrent fetches share one `list_repos` call; a short fetch deadline bounds `list_repos`
- [x] T006 [US2] Implement the bounded, cached, shared `repoUrls` per plan.md; the tests pass
- [x] T007 Run `pnpm check`

## Dependencies

- Phase 1 then Phase 2, same files. Both phases are small and run as one dispatch, a recorded grouping call.
