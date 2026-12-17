# G. Automation

The Automation page (`/agents`): Runs, Schedules, Runbooks, Reports. Plus what automation feeds:
the weekly retrospective and agent pull requests.

## UC-G01 See what automation needs from me

Actors: Owner
Scenes:

- **S1 Needs you (main).** Above the tabs, "Needs you" lists each run waiting on approval and each
  schedule whose last run failed, one link each. Tabs carry a count only for those.
- **S2 Nothing needs you.** No list and no counts.
- **S3 Tab address.** Choosing a tab puts `#runs`, `#schedules`, `#runbooks` or `#reports` in the
  address; a link opens that tab.

Grounding: `docs/help/agents.md`; e2e `agents.spec.ts`.

## UC-G02 Make a job repeat

Actors: Owner; Scheduler
Scenes:

- **S1 Create (main).** Schedules > "New schedule": Title, Job, Repeats (every N units, daily at,
  weekly on), "Create schedule". It lists with its next run.
- **S2 Weekly digest suggestion.** With no digest schedule, the page suggests "Weekly digest —
  Mondays 07:00"; "Add" creates it.
- **S3 Run now.** "Run now" starts it at once; refused while the previous run still runs.
- **S4 Edit, pause, resume, delete.** "More actions" > Edit ("Save changes"), Pause (row shows
  "Resume"), Delete (asks first).
- **S5 Last run failed.** The schedule appears under "Needs you" and in the Inbox.
- **S6 Invalid repeat (failure).** Every 0 minutes is refused.

Grounding: `docs/help/create-a-schedule.md`; e2e `schedules.spec.ts`.

## UC-G03 Have an agent check a VM

Actors: Owner; Agent; Agent runtime
Scenes:

- **S1 Check this VM (main).** VM Actions > "Check this VM"; a run starts; its page shows the brief
  (what was asked, state, a sentence, three facts), then "What it did" (one line per tool call,
  opens to JSON) and "About this run".
- **S2 Run proposes a plan.** Under the brief, "It proposes this plan" with "Approve and run",
  "Approve only", "Reject" (non-destructive); a destructive one links to its plan page.
- **S3 Finished.** The sentence is the agent's result in its own words, labelled as such; facts are
  agent, duration, what it changed.
- **S4 Cancel.** "Cancel run" stops it.
- **S5 Runtime unavailable (failure).** The run fails to start and says why; "Add one in Settings".
- **S6 Real runtime.** Paperclip, OpenClaw or Hermes runs the same flow through MCP.

Grounding: `docs/agent-runtimes.md`, `docs/help/agents.md`; e2e `agents.spec.ts`, `paperclip.spec.ts`.

## UC-G04 Run a runbook

Actors: Owner; Knowledge sources (runbook documents); Host (runbook account)
Scenes:

- **S1 Start the run (main).** Runbooks tab lists runbooks with "Can be run from here", "Read only"
  or how many steps cannot run. Owner opens one: brief, "Start the run". Read steps run on their
  own; the run stops at a command: "Step 2 of 4 is waiting for you"; the step shows the exact
  command, where it runs and as whom; "Approve and run"; the output shows in the step (stdout,
  stderr, exit code).
- **S2 Approve only, Run now.** As UC-D01 S2 inside the step.
- **S3 Approve all commands once.** With two or more commands, "Show me both commands now and
  approve once"; every command shown; approve together; "Run the approved commands".
- **S4 A command fails.** The approval for the rest ends; the next command asks again.
- **S5 Destructive step.** The step links to its plan page.
- **S6 A run is already open.** "Start the run" asks whether to continue it.
- **S7 Earlier runs.** The Earlier runs tab lists them.

Grounding: `docs/runbooks.md`, ADR-0131, ADR-0132; e2e `runbooks.spec.ts`.

## UC-G05 Read the weekly digest

Actors: Owner; Scheduler
Scenes:

- **S1 Reports tab (main).** Digests listed with their first finding and when written; opening one
  (`/agents/reports/<id>`) shows what changed, failed, drifted, is unverified, went unhealthy.
- **S2 Write now.** "Write now" writes a digest of the last seven days.

Grounding: `docs/help/agents.md`.

## UC-G06 Review the weekly retrospective

Actors: Owner; Retrospective
Before: At least one miner enabled.
Scenes:

- **S1 Review proposals (main).** The Inbox item "Weekly retrospective" opens `/retrospective/<id>`
  listing proposals: add knowledge, make an eval case, write down a lesson, draft a runbook, policy
  hint, remember a fact. Each has Accept and Dismiss; nothing is accepted on its own.
- **S2 Accept a knowledge gap.** Opens a research item with the questions and sources searched.
- **S3 Accept a lesson or runbook draft.** Opens the review in Ask, prefilled and citing audit rows;
  nothing written until confirmed there.
- **S4 Policy hint.** Accept marks it noted and shows a Cedar snippet to copy.
- **S5 Chain does not verify (failure).** "Weekly retrospective stopped" under "Cannot wait"; nothing
  proposed.

Real two-day production runs belong to the live test plan (tests 54, 61, 64).
Grounding: `docs/help/weekly-retrospective.md`, `docs/retrospective.md`.

## UC-G07 Review an agent's fix as a pull request

Actors: Agent; Forge; Owner
Scenes:

- **S1 Draft PR (main).** An agent proposes a config, docs or re-pin fix; a draft pull request opens;
  the run page's "About this run" links it. Review happens on the forge.
- **S2 Refused.** A change outside the key's repositories or touching a forbidden path is refused
  and audited.
- **S3 Never merged by infra-plane.** It never marks ready or merges.

Grounding: `docs/agent-fix-pull-requests.md`, ADR-0073; e2e `fix-pull-requests.spec.ts`.
