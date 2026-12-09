# Contract amendment: record type `task-log` (2026-12-09, spec 005)

This amends the record-type list in `specs/001-vm-lifecycle/contracts/record-store-port.md`
for this slice. That file is not rewritten.

- **New type**: `task-log`. It is owned by the built-in store (ADR-0011 routing table).
- **Required capability**: `conditionalWrite`.
- **Operations used**: `get`, `put`, `compareAndSet`. No new port operation.
- **Contract test**: the record-store contract suite round-trips a `task-log` record through
  `put`, `get` and `compareAndSet`, including a stale-version conflict. Both store adapters must
  pass it.
