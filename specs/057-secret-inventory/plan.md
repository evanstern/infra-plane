# Implementation Plan: Secret inventory (names only)

**Branch**: `claude/project-thread-ke5s57` | **Date**: 2026-12-12 | **Spec**: [spec.md](spec.md)

## Summary

A `secret-source` port (metadata only) with `stack-refs`, `vaultwarden` (via `bw serve`, opt-in)
and `fake` adapters; a core inventory joining references and managed entries through config
mapping and rotation rules; `list_secrets`, `/api/secrets`, the `secret.rotation-overdue` Inbox
kind; `/secrets`, the Secrets tab, the Secret state family; docs per adapter. Decisions:
[research.md](research.md).

## Technical Context

TypeScript on Node; no new dependency (`bw serve` over HTTP with fetch; YAML via spec 056's
adapter). No stored records. Tests: vitest, a secret-source contract suite with the strict
no-value assertion, a fake `bw serve` HTTP server, the redaction test; e2e in CI.

## Constitution Check

- [x] I. No site data and no secrets: fixtures use placeholders; values never stored or logged.
- [x] II. Ports and adapters: new port, three adapters, contract suite.
- [x] III. Gate writes: read only.
- [x] IV. Cite or abstain: refusals for value requests.
- [x] V. Vertical slice.

## Project Structure

```text
packages/contracts/src/secrets.ts
packages/core/src/ports/secret-source.ts, app/secrets.ts, app/operations/secrets.ts, app/inbox/kinds/secret-rotation-overdue.ts
packages/core/test/contract/secret-source.contract.ts
packages/secrets-fake/  packages/secrets-vaultwarden/  (stack-refs in core over desired-state)
packages/desired-iac-dir (names-only secret refs)
apps/server/src/secrets-wiring.ts, config.ts   apps/api/src/api/secrets.ts
apps/web/app/routes/secrets.tsx, estate.stacks.$stack.secrets.tsx, estate.services.$service.secrets.tsx
e2e/secrets.spec.ts  docs/secrets.md
```

## Phases

1. Contracts, port, contract suite. 2. Adapters (fake, vaultwarden, stack-refs with iac-dir
extraction). 3. Core, operation, Inbox kind, config, wiring, routes, redaction test. 4. Web.
5. E2E and docs.
