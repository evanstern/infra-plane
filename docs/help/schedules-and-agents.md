---

title: Schedules and agents
page: /agents
---

# Schedules and agents

The Agents page has four sections: Runs, Schedules, Runbooks and Reports. "Agent keys" links to
the keys agents use.

## Create a schedule

In the "Schedules" section choose "New schedule". Fill in "Title", then choose a "Job", for example
checking every source. Under "Repeats" choose one of "Every N minutes, hours or days" (set "Every"
and "Unit"), "Daily at a time" (set "At") or "Weekly on a day" (set "Day" and "At"). Times are in
the deployment's time zone. Choose "Create schedule".

## Add the weekly digest

If no digest schedule exists, the page suggests "Weekly digest — Mondays 07:00". Choose "Add" to
create it. It writes a report of what changed, failed, drifted or is unverified.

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
Open one to see what the agent did. To start a run, open a VM and choose "Check this VM", or choose
"Investigate" on an Inbox item. If the page says no agent runtime is configured, use "Add one in
Settings".

## Run a runbook

"Runbooks" lists runbooks with their runnable steps. Open one and choose "Run runbook".
