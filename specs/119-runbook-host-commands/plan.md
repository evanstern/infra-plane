# Implementation Plan: Runbook host-command steps

**Spec:** 119 · **Card:** TASK-148 · **ADR:** 0075

| Layer | Where | Change |
| ----- | ----- | ------ |
| Contracts | `packages/contracts/src/host-command.ts`, `plans.ts`, `runbooks.ts`, `host-access.ts`, `deploys.ts` | run result, params, plan target and fingerprint; `host.command` plan action; command cell and step views; `runbook` account; preview kind |
| Port | `packages/core/src/ports/host-command.ts` | `HostCommandPort`, `HostCommandError` |
| Gate | `packages/core/src/app/gate-host-command.ts`, `gate.ts` | action family: plan, fingerprint, drift, run once, redact, record; operator only |
| Records | `record-store.ts`, `startup-checks.ts`, `apps/server/src/record-types.ts` | `host-command-run`, keyed by plan id |
| Adapters | `packages/host-fake/src/command.ts`, `packages/host-ssh/src/command.ts` | fake with canned output; ssh with `/bin/sh -c`, quoting, caps; one contract suite |
| Host access | `packages/core/src/app/hygiene/host-access.ts`, server config, web form | `runbook` account (file and app layers) |
| Parser | `packages/core/src/app/runbooks/parse.ts` | `infra-plane-sh` cells, quoting of substituted values |
| Run service | `packages/core/src/app/runbooks/service.ts` | command steps: preview, plan, settle from the run record; blocked states |
| Refusals | `operations/plans.ts`, `apps/api/src/api/plans.ts` | `plan_change` and `POST /api/plans` refuse `host.command` |
| Wiring | `apps/server/src/config.ts`, `host-wiring.ts`, `app.ts` | `IP_RUNBOOK_COMMANDS` |
| Web | runbook page, host access section, plan card | command text, output panels, off and blocked notes, account fields |
| Demo | `source-fake/src/demo.ts`, `host-fake/src/demo.ts`, `deploy/compose.demo.yaml` | an `uptime` step on VM 9004 |
| Docs | `docs/runbooks.md`, `docs/deploy.md`, `docs/host-hygiene.md`, ADR-0075 | cells, quoting, account, switch |
| Tests | contracts, core, both adapters, server, web, `e2e/runbooks.spec.ts` | SC1 to SC8 |

Interpretations: the plan target kind is `host-command`; output lives on a separate record, not the
plan or audit; command steps use effect `change` and preview before confirm; a blocked step (off,
or no account) refuses without changing the run; not marked risky, no safety snapshot; a signalled
command reports exit code -1; the ssh deadline is the shorter of the plan's and the timeout.
