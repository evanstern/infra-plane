# Implementation Plan: Host hygiene

**Spec**: [spec.md](spec.md) · **Task**: TASK-42 · **Spec number**: 048 · Branch base: TASK-38 (scheduler)

## Patterns to follow (already built)

- **A port with fake and real adapters, plus a hosts file:** TASK-45 runtime (`packages/core/src/ports`
  runtime port, `packages/runtime-fake`, `packages/runtime-docker`, `IP_RUNTIME_HOSTS_FILE`,
  `docs/runtime-relay.md`, ADR-0026) and TASK-66 health (`IP_HEALTH_SOURCES_FILE` with
  `identityEnv`-style secret naming, ADR-0027). Mirror their config parsing, demo `fake` mode and
  production refusal.
- **Scheduler job kinds:** `packages/core/src/app/scheduler/jobs.ts` (`createJobRegistry({ kinds, sources })`,
  `defineJob`), `jobs/sources-check.ts`; server wiring in `apps/server/src/scheduler-wiring.ts`.
- **Health tab:** TASK-66's Health tab in `apps/web` (entity-tabs) — add a hygiene section.
- **Reports registry:** the Backups and Health reports (`/estate/reports/:report`); check whether a
  Hygiene report exists (TASK-46) and extend or create it per spec D6.
- **Inbox kinds** (`packages/core/src/app/inbox/kinds/*`, `evidence-bodies.ts`), **operations**
  (`packages/core/src/app/operations/*`, MCP golden), **state table** (`packages/ui/src/lib/states.ts`,
  `packages/ui/src/styles/contrast-pairs.json` viewSets, `node scripts/check-tokens.mjs`, gallery and README).

## Design

- `packages/core/src/ports/host-facts.ts`: `HostFactsPort { targets(); collect(target, deadline) }`, `HostFacts`
  types (zod in contracts `host-hygiene.ts`). Error words: unreachable, unauthorized, host-key-mismatch,
  timeout, unsupported.
- `packages/host-fake`: deterministic facts for the fake VMs (one with security updates, one with reboot
  required, one clean, one unknown/unreachable), shared keys across hosts.
- `packages/host-ssh`: `ssh2` client (add the dependency; pure JS), strict host-key verification from the
  known-hosts file, runs the embedded collector script (a constant string; sudo -n path when configured),
  parses sectioned output. Fixtures: recorded apt and dnf outputs with and without sudo, failure cases.
  A test asserts the script contains no write commands (no apt/dnf install/upgrade/remove, no `>` redirects
  to files outside /tmp... keep: no redirects at all, no rm/mv/cp/tee/sed -i/chmod/chown/useradd).
- Core `app/hygiene/`: state derivation (worst-of with the 3-day staleness), job kind `hygiene.collect`
  (record effect; 4 parallel; per-target deadline; retention 30 per target), service for reads
  (`entity(id)`, `report()` with the key table), inbox kind `hygiene.attention`, operations
  `get_host_hygiene`, `list_host_hygiene`.
- Record type `host-facts` (port union, startup-checks conditionalWrite, server record-types).
- State family Hygiene in `states.ts` (D5 table), viewSets Inbox gains Hygiene, gallery + README entry.
- API `GET /api/hygiene` (report) and `GET /api/hygiene/:entity`; web hygiene section on the Health tab
  (VM and node), Hygiene report host section + key table, evidence body.
- Config `IP_HYGIENE_HOSTS_FILE`, `IP_HYGIENE=fake`; docs `docs/host-hygiene.md` (read-only account,
  optional sudoers line for the collector, known-hosts, file format) and `docs/deploy.md` rows.
- ADR `docs/adr/00NN-host-facts-port.md` (next free number; renumber on merge if taken).
- Board: a new card "Patch a VM through a gated plan" depending on TASK-42 (created by the orchestrator).

## Testing

Core: derivation, staleness, job (partial failure, all fail, retention, parallel cap), inbox kind, operations.
host-ssh: parser fixtures, error mapping, read-only script assertion, no key body or secret in outputs.
Server/API: config refusal cases, routes. Web: section, report, key table, empty and not-configured states.
e2e `e2e/hygiene.spec.ts` (CI; demo stack uses `IP_HYGIENE=fake` — add it to `deploy/compose.demo.yaml`).
Screenshots: Health tab hygiene section at 1440 (light, dark) and 390, the Hygiene report, into `screens/`.
