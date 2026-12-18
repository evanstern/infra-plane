# infra-plane use cases

What infra-plane is for, written as **actors** playing **scenes**. This folder is the reference
for three things:

1. **Review.** The owner walks the use cases with an AI session, one at a time, and notes what should
   change. A use case is the unit of discussion for new features, refactors and UI restructuring.
2. **The manual test script** (`script/`). Every scene of every use case is one test, written so a
   person (or a person with an AI beside them) can run it again and get the same result.
3. **The automated suite (later).** The script is written to convert one-to-one into Playwright
   tests: stable ids, a named starting state, one action per step and one observable expectation
   per step.

Task: TASK-230.

## How the files fit

| File                                                             | What it holds                                                    |
| ---------------------------------------------------------------- | ---------------------------------------------------------------- |
| [actors.md](actors.md)                                           | Every actor: people, agents, the app's own jobs, outside systems |
| [01-access-and-shell.md](01-access-and-shell.md)                 | Signing in, roles, the shell, the command bar                    |
| [02-inbox.md](02-inbox.md)                                       | Daily triage in the Inbox                                        |
| [03-estate.md](03-estate.md)                                     | Browsing and understanding the estate                            |
| [04-plans.md](04-plans.md)                                       | Changing anything: plans, approval, apply                        |
| [05-reports-backups.md](05-reports-backups.md)                   | Reports, backups, restore drills                                 |
| [06-assistant.md](06-assistant.md)                               | The assistant, Ask, capture, memory, the guard                   |
| [07-automation.md](07-automation.md)                             | Schedules, agent runs, runbooks, reports, pull requests          |
| [08-incidents-timeline-audit.md](08-incidents-timeline-audit.md) | Incidents, Timeline, Audit, Secrets                              |
| [09-alerts.md](09-alerts.md)                                     | Alerts in, notifications out, detectors                          |
| [10-settings.md](10-settings.md)                                 | Settings and configuration from the app                          |
| [11-agents-and-gateway.md](11-agents-and-gateway.md)             | Agents, agent keys, the MCP gateway, policy                      |
| [12-household.md](12-household.md)                               | The household status page                                        |
| [13-deploy-and-adopt.md](13-deploy-and-adopt.md)                 | Deploying, adopting, upgrading infra-plane                       |
| [script/README.md](script/README.md)                             | The manual test script: how to run it, then one file per area    |

## How a use case is written

```
## UC-B03 Snooze an Inbox item            <- id: area letter + number, never reused
Actors: primary, then supporting           <- names from actors.md
Goal: what the primary actor wants, in their words
Trigger: what makes it start
Before: the state that must hold first
Scenes:
  S1 <name> (main)                         <- the path that usually happens
  S2 <name>                                <- a variation that still reaches the goal
  S3 <name> (failure)                      <- the goal is refused or fails, and how it shows
After: what is true once the main scene ends
Rules: invariants the scenes must never break
Grounding: help note, design doc, spec, existing e2e spec
```

A **scene** is one run of the story from trigger to end, told as numbered beats. Each beat names
who acts and what they see. A test in the script exercises exactly one scene, so its id is the
scene's id: test `B03-S2` runs scene S2 of UC-B03.

## Ids

| Letter | Area                                |
| ------ | ----------------------------------- |
| A      | Access and shell                    |
| B      | Inbox                               |
| C      | Estate                              |
| D      | Plans                               |
| E      | Reports, backups and drills         |
| F      | Assistant                           |
| G      | Automation                          |
| H      | Incidents, Timeline, Audit, Secrets |
| I      | Alerts                              |
| J      | Settings                            |
| K      | Agents and the gateway              |
| L      | Household                           |
| M      | Deploy and adopt                    |

An id is never reused. A retired use case keeps its id with the line `Retired: <date>, <why>`.

## Rules every use case inherits

These hold in every scene. A test that sees one broken fails, whatever its own steps say.

- **R1 Read before speaking.** A fact shown to a person was read from a source, and the page can
  say from which and when.
- **R2 Nothing changes without a plan a person approves.** The assistant, agents, schedules and the
  command bar may propose; only an owner or operator approves; applying is a separate checked step
  (one press for "Approve and run" on a plan that is not destructive).
- **R3 Destructive means one more step.** A rollback or delete shows what will be lost, needs the
  loss acknowledged and is approved only on the plan page.
- **R4 Secrets are never shown.** Names, sources and ages only. Keys are named by the variable that
  holds them.
- **R5 Everything is audited.** Every tool call, change and decision has an audit row.
- **R6 Less on the page.** A page shows what must be seen; the rest is one click away (the
  declutter rules: briefs, "Needs you" first, tabs for different purposes, rows that open in
  place for one kind of thing). the owner's rule, 2026-12-16.
- **R7 Pretty JSON.** Any JSON shown is pretty-printed with 2-space indents.
- **R8 Scope.** A person sees and acts only on what their role and scope cover.

## Environments

The script runs on the **demo stack** (`deploy/compose.demo.yaml`): a fixed seed, fake adapters
with control ports, and three demo people. That is what makes it repeatable. Where a scene only
means something on real infrastructure, the use case says **Prod** and the script marks the test
as a production check (read-only unless the owner approves the write). Real-host runs of the sandbox
adapters, the memory miner and the other items of live tests 54 to 64 stay in the live test plan.
