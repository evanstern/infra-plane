# Spec 141: Rename the top bar's "Agents" to "Automation"

Card: TASK-166. Decision: `docs/decisions/task-158-declutter-plan-runbook.md` ("What stays as built":
the operator's rename from the live test of 2026-12-16). Mock-up: `docs/design/declutter/round-2/index.html`
(top bar) and `docs/design/declutter/phase-3/round-1/index.html` (page heading).

## What is built

1. The top bar link reads **Automation**, with the description "Runs, schedules, runbooks and reports".
   The section id and the path `/agents` stay, so every existing link, bookmark and e2e route works.
2. The page heading, the document `<title>`, breadcrumbs and back links of `/agents` and of every page
   under it (run pages, runbooks, reports, schedules) read "Automation" where they named the section
   "Agents". Words that mean the agents themselves (an agent run, agent keys, agent runtimes) stay.
3. The command bar's navigation entry, assist profile labels and `docs/help` notes that name the
   section are renamed; the help notes say the page was called Agents before 2026-12-16.
4. Nothing else on the page changes (the tabs are TASK-181).

## Acceptance

- SC1. The top bar, page heading and breadcrumbs read Automation (web tests + e2e text updated).
- SC2. `/agents`, `/agents#runs`, `/agents#schedules`, `/agents#reports`, `/agents?new=schedule` and
  run page paths still resolve as before.
- SC3. `pnpm check` green.
