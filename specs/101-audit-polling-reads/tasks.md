# Tasks: Audit log without polling rows

- [ ] T001 Core: `kind` on AuditInput/AuditBody (required input, hashed when present); read-window dedupe in createAuditService with injected clock and bounded map; `kind` filter in queryAudit; IP_AUDIT_READ_WINDOW_SEC config with startup schema check; unit tests (D1, D2)
- [ ] T002 Callers: `audited()` derives kind from method (override option); registry/MCP/chat paths from effect class; every other `audit.record` caller passes `change`; API audit route `kind` filter; tests (D1, D3)
- [ ] T003 Web audit page "Show" control (default Changes and decisions), old-rows note; ADR-0085 and index; docs/deploy.md row and audit docs; e2e; `pnpm check` (D3, D4, D5)
