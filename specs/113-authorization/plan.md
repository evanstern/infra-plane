# Implementation Plan: Multi-user authorization

**Spec**: [spec.md](spec.md). Task TASK-71, spec 113, ADR-0100.

## Where the code goes

- `packages/core/src/ports/authorization.ts`: `AuthorizationPort` (`decide`, `validate`,
  `capabilities`) and the principal, action, resource and decision types.
- `packages/core/src/app/authz/`: the service every caller uses (binding records, owner
  seeding, last-owner rule, list filtering helpers, check access), the legacy and fake
  adapters, resource parentage (node, VM, host, stack, workload, share, service), operation
  enforcement and the tier of a tool set.
- `packages/authz-cedar`: the Cedar adapter (`@cedar-policy/cedar-wasm`), the schema and the
  base policies. Role bindings become template-linked policies, so decisions name bindings.
- Enforcement points: `invokeOperation` (before the audit entry), the gate (propose, approve,
  reject, apply), the API middleware (Settings and estate-level routes), `scopeFilter` on list
  operations and the API list routes, the MCP `tools/list` filter.
- `packages/contracts`: authorization schemas, agent-key tier, error codes `authz.denied` and
  `authz.last_owner`.
- `apps/server`: `IP_AUTHZ*` config, `authz-wiring.ts` (build, bind the inventory tree, start),
  passed through `buildDomainServices`, `createApp` and `index.ts`.
- `apps/web`: Settings, People and access; tier field on Agent keys; owner-only Settings and
  menu; the plan page's reason when a decision is refused.
- Demo: `deploy/demo/authz-bindings.json` and `IP_AUTHZ=cedar` in the demo compose only.
- Docs: `docs/authorization.md`, `docs/deploy.md` rows, the ADR index row.

## Tests

Adapter contract suite (legacy, fake, cedar), Cedar policy tests per role rule, scope
inheritance, tier caps, self-approval, enforcement and filter tests in core, API and MCP tests
in the server, web component tests, and `e2e/authorization.spec.ts`.
