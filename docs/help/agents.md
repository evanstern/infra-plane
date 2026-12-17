---

name: agents
title: Automation page
description: The Automation page: Runs, Schedules, Runbooks and Reports, and how to follow a run, read a report or run a runbook.
kind: page
page: /agents
related: [create-a-schedule, schedules-vs-agents, investigate-an-inbox-item]
---

# Automation page

The Automation page (called Agents before 2026-12-16) has four tabs: Runs, Schedules, Runbooks and Reports. One tab shows at a
time, and the page opens on Runs. Choosing a tab puts its name in the address (`#runs`, `#schedules`, `#runbooks`,
`#reports`), so you can share the link. How the four differ: [[schedules-vs-agents]].

## Needs you

When something waits for you, a short list headed "Needs you" sits above the tabs. It names each run that waits for
your approval ("... waits for you") and each schedule whose last run failed ("<title>: last run failed ..."), one line each,
with a link. Choose a line to open the run, or to jump to the schedule. A tab shows a number only when something in it
needs you: Runs counts the runs that wait, Schedules counts the schedules whose last run failed. When nothing needs you,
the list and the numbers are not there.

The keys agents use are in [[settings]], on the Access tab, under "Agent keys".

## Schedules

To make a job repeat, see [[create-a-schedule]].

## Edit, pause or delete a schedule

Each schedule row is one line; choose the line to open its last runs. The row shows one button,
"Run now" (or "Resume" when the schedule is paused). The "More actions" menu holds "Edit", "Pause"
(only while the schedule runs) and "Delete", which still asks before it deletes. An edit ends with "Save changes". "Run now" starts the job at once; it is not started if the previous
run is still running.

## Read a report

The "Reports" tab lists digests, each with one line of what it found (its first finding) and when it was written. Choose "Write
now" for a digest of the last seven days. A weekly digest gathers what changed, failed, drifted, is
unverified and went unhealthy.

## Follow a run

The "Runs" tab lists agent runs, one line each: the state, what was asked, its kind and tool calls (or what it waits for),
the agent and when it started.
Open one to see what the agent did. To start a run, open a VM, open its "Actions" menu and choose "Check this VM"
([[vm-page]]), or choose "Investigate" on an Inbox item ([[investigate-an-inbox-item]]). If the
page says no agent runtime is configured, use "Add one in Settings".

### The run page

The run page is a brief. The title is what was asked, with the run's state beside it, one sentence on where the run
stands and three facts. While the run waits on a plan, the sentence says so and the facts are the agent, when it started
and what it found. When the run has finished, the sentence is the agent's result, in its own words (the page says so), and
the facts are the agent, how long it took and what it changed.

When the run waits on a plan, the plan itself is shown under the brief, headed "It proposes this plan", with its buttons.
A plan that is not destructive can be approved there: "Approve and run" approves it and runs it, "Approve only" approves it,
"Reject" rejects it. A destructive plan has no approve button on the run page; it shows a link to its plan page, where you
review and approve it ([[approve-a-plan]]). An agent can propose a plan and cannot approve it; only you do. Under the plan
sit the run's own actions, "Cancel run".

Three tabs hold the rest. "What it did" lists each tool call as one line, in words, with its number and time; choose a line
to see the tool's name, what the agent asked with and the answer, as formatted JSON. "What it thinks" appears for an
investigation and lists its hypotheses, with a mark for the leading one and for those ruled out. "About this run" holds the
agent and its runtime, the kind of run, who asked and when, what it is about, the runbook it loaded, what its key allows,
its plans, any pull requests it opened, and the run id.

## Run a runbook

The "Runbooks" tab lists runbooks and says in words whether each can be run from here ("Can be run from here", "Read only,
no steps run from here", or how many steps cannot run), with its last run. Open one to see its brief: the title, one line
saying how many steps read and how many run a command, and one main button, "Start the run". Steps
that only read run on their own; the run stops at each command and waits for you ("Step 2 of 4 is
waiting for you"). That step shows its plan: the exact command, where it runs and as whom. Press "Approve and run" to
approve and run it right there, or "Approve only" to run it later with "Run now"; its output shows in the step. A plan that
deletes or replaces something is approved on its plan page instead (the step links to it). A runbook with two or more
commands offers "Show me both commands now and approve once" at the start: you see every command in full, approve them
together, and press "Run the approved commands"; each command is still its own plan, and a failed command ends the
approval so the next ones ask you again. The tabs below the brief
are Steps (one line each; open a step to see its command and output), About this runbook, and
Earlier runs. If a run of the runbook is already open, "Start the run" asks whether to continue it
first.
