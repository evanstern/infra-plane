---

name: agents
title: Automation page
description: The Automation page: Runs, Schedules, Runbooks and Reports, and how to follow a run, read a report or run a runbook.
kind: page
page: /agents
related: [create-a-schedule, schedules-vs-agents, investigate-an-inbox-item]
---

# Automation page

The Automation page (called Agents before 2026-12-16) has four sections: Runs, Schedules, Runbooks and Reports. "Agent keys" links to
the keys agents use. How the four differ: [[schedules-vs-agents]].

## Schedules

To make a job repeat, see [[create-a-schedule]].

## Edit, pause or delete a schedule

Each schedule row offers "Pause" (and then "Resume"), "Run now", "Edit schedule" and "Delete". An
edit ends with "Save changes". "Run now" starts the job at once; it is not started if the previous
run is still running.

## Read a report

The "Reports" section lists digests with their "Facts" and when they were "Written". Choose "Write
now" for a digest of the last seven days. A weekly digest gathers what changed, failed, drifted, is
unverified and went unhealthy.

## Follow a run

"Runs" lists agent runs with their state, kind, agent, what was asked, tool calls and start time.
Open one to see what the agent did. To start a run, open a VM and choose "Check this VM"
([[vm-page]]), or choose "Investigate" on an Inbox item ([[investigate-an-inbox-item]]). If the
page says no agent runtime is configured, use "Add one in Settings".

## Run a runbook

"Runbooks" lists runbooks with their runnable steps. Open one to see its brief: the title, one line
saying how many steps read and how many run a command, and one main button, "Start the run". Steps
that only read run on their own; the run stops at each command and waits for you ("Step 2 of 4 is
waiting for you"). Open that step, review what it will do and confirm it. The tabs below the brief
are Steps (one line each; open a step to see its command and output), About this runbook, and
Earlier runs. If a run of the runbook is already open, "Start the run" asks whether to continue it
first.
