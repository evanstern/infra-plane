# Implementation Plan: Image update inbox

**Spec**: `spec.md` · **Task**: TASK-61 · **ADR**: 0063 (image-updates port; lane C owns 0060-0069).

## Summary

A new read port, `image-updates` (renovate-pr, registry, fake), lists available image updates. A
service merges findings across sources, stores reads and summaries, raises one `image.update` Inbox
item per image and candidate, and serves an Updates page. Changelog summaries come from the LLM
port. For a finding with no proposal, the operator opens a draft bump pull request through the
spec 072 forge-change port after a confirm card with the diff.

## Technical Context

TypeScript on Node. `renovate-pr` composes `ForgeHistoryPort` (spec 070) and the desired-state
port (spec 056); `registry` uses `fetch` against the OCI distribution API with the bearer-token
challenge, and the desired-state port for declared units. The bump operation composes the
desired-state files and `ForgeChangePort` (spec 072). Summaries use `LlmProviderPort.complete` with
the untrusted wrapper of spec 038. New records: `image-update-check`, `image-update`. Tests: vitest,
a contract suite, a fake registry HTTP server, fixture Renovate PR bodies, the fake forge, the fake
LLM; redaction test; e2e on fakes.

## Constitution Check

- [x] I. No site data: sources, registries, repos are config; placeholders in examples and fixtures.
- [x] II. Ports and adapters: one new port, three adapters, contract suite; composes existing ports.
- [x] III. Gate writes: the only write is a draft PR after an operator confirm card; nothing merges.
- [x] IV. Cite or abstain: every summary links its notes and is marked as the model's; a failed
  source or unchecked image is named.
- [x] V. Vertical slice.

## Project Structure

```text
packages/contracts/src/image-updates.ts (findings, views, API, config shapes); errors (image.*)
packages/core/src/ports/image-updates.ts; test/contract/image-updates.contract.ts
packages/core/src/app/image-updates/ (tags compare, service, records, summaries, inbox kind, job, operations)
packages/image-updates-fake/ packages/image-updates-renovate/ packages/image-updates-registry/
apps/server/src/image-updates-wiring.ts, config.ts (IP_IMAGE_UPDATES_FILE, IP_IMAGE_UPDATES)
apps/api/src/api/image-updates.ts
apps/web: /updates page, evidence body, stack page section, Open bump PR confirm card
e2e/image-updates.spec.ts  docs/image-updates.md
```

## Phases

1. Contracts, port, contract suite, tag comparison. 2. Adapters (fake, renovate-pr, registry).
3. Core: service, records, summaries, Inbox kind, job, operations (read + bump), redaction.
4. Server, config, API, demo. 5. Web. 6. E2E, docs.
