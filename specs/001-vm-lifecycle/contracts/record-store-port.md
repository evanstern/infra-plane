# Contract: record-store port (slice-1 subset of ADR-0011)

The gate, the audit log and the session layer reach storage only through this port. The core
contains no SQL. Types are in `packages/core/src/ports/record-store.ts`. The built-in PostgreSQL
adapter (`packages/store-postgres`) and an in-memory adapter pass the contract suite in
`packages/core/test/contract/record-store.contract.ts`.

## Record types in this slice

`plan`, `approval`, `audit`, `session`, `agent-key`, `target-counter`. All are owned by the
built-in store (ADR-0011 routing table).

## Operations

| Operation | Notes |
|---|---|
| `capabilities(type)` | `{ appendOnly, transactions, conditionalWrite, retention }` |
| `put(type, record)` | Create; fails with `Exists` on a duplicate id |
| `get(type, id)` | `record \| null` |
| `query(type, filter, page)` | Filter by time range and by named attributes; cursor pagination, newest first |
| `append(type, build)` | Append-only types. `build(prev)` receives the last record and returns the next, so the audit chain is computed under the store's single-writer lock |
| `transact(fn)` | Runs `fn(tx)` atomically; `tx` offers `get`, `put`, `compareAndSet` |
| `compareAndSet(type, id, expectedVersion, next)` | Writes only if the stored `version` equals `expectedVersion`; else `VersionConflict` |
| `export(type, cursor)` / `import(type, records)` | ADR-0011 handover; implemented and tested now, used later |

## Capability requirements the gate enforces at start-up

| Type | Required |
|---|---|
| `plan`, `approval`, `target-counter` | `transactions`, `conditionalWrite` |
| `audit` | `appendOnly` |
| `session`, `agent-key` | `conditionalWrite` |

infra-plane refuses to start if the configured owner of a type lacks a required capability.

## Contract suite

1. `put` then `get` round-trips every field; a second `put` with the same id fails.
2. `compareAndSet` with a stale version fails; with the current version succeeds once.
3. Two concurrent `compareAndSet` calls on the same version: exactly one succeeds.
4. `transact` rolls back every write when `fn` throws.
5. `append` under 50 concurrent writers yields a gap-free sequence and an unbroken hash chain.
6. `append`-only types reject `put`-style updates and deletes.
7. `query` filters by time range and attribute and pages without duplicates or gaps.
8. `export` then `import` into an empty store reproduces count and content hashes.

## Amendment note (2026-12-09)

Spec 005 adds the `task-log` record type. It needs only `put` and `compareAndSet`. See
`specs/005-log-timestamps/contracts/record-store-task-log.md`. The text above is unchanged.
