# Plan: Secrets broker with short-lived credentials (spec 115)

Order of work follows the design decisions in `spec.md`; each step is a slice of the one TASK-72 PR.

1. **Ports and service** (D1, D5, D7): `credential-broker` and `root-secret` ports, static, fake and env adapters in core, the credential service, the revoke-retry job and the `credential` record type, the `credentials.unavailable` registry code, and the contract suites.
2. **Gate apply path** (D4, D6, D8): an optional per-call credential on the hypervisor and forge write calls; the gate issues before the intent audit, refreshes under 30 seconds, revokes before the plan is finished, and fails closed. The audit entries carry `credential`.
3. **Adapters** (D2, D3): `broker-proxmox`, `broker-github-app` and the Vaultwarden root source, each tested against a fake target; key pairs are generated at test time.
4. **Config, wiring and API** (D2, D3, D9): `IP_BROKER_*` variables, `buildCredentials`, passed explicitly from `index.ts` to `createApp`; `GET /api/credentials`.
5. **Settings page and demo** (D6, D9): Settings > Credentials; the demo runs `fake` brokers; an e2e walk.
6. **Docs** (D11): `docs/credentials.md`, `docs/deploy.md` rows, the ADR index row.

## Interpretations

- The retry job runs every 5 minutes, the scheduler floor, not every minute.
- Settings > Credentials is operator-only: the owner helper of ADR-0100 is not on this branch.
- A static broker means the gate asks for nothing, so SC1 holds by construction.
- Only VM-target plans ask for a credential; reads and polling use the long-lived tokens.
