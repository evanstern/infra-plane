---

name: plan-page
title: Plan page
description: One plan's page: what it will do in a sentence and a few facts, the buttons of its state, and tabs for the steps, checks, the exact change, what it touches and its history.
kind: page
page: /plans/:id
related: [approve-a-plan, approve-a-destructive-plan, plans-and-approval, sandbox-checks]
---

# Plan page

The plan page opens with what the plan will do: a title, its state, who proposed it and when it
expires, one sentence, and a few key facts (a backup is shown by its time and size, with the file
name as fine print). The buttons of the plan's state come next. This is where you approve it:
[[approve-a-plan]]. A destructive plan has one more step: [[approve-a-destructive-plan]].

A plan made before plans had a brief shows its target and its expected result in the same place.

## The tabs

Below the buttons, the detail is in tabs. A tab with nothing behind it is not shown. The address
carries the tab (`#checks`), so a link can open one.

- **Steps**: one line per step, in words, with its state, its time and, once it has run, a short
  result. Choose a step to open its parameters, its output and its raw JSON in place.
- **Checks**: the drift check, the checks a drill will run, any warnings you must accept, and a check run in a sandbox ([[sandbox-checks]]).
- **Exactly what will run**: the raw change read from the stored plan: the command or diff, the
  action and its parameters as formatted JSON.
- **What it touches**: the target, what it affects, the backup disks and the packages.
- **History**: who approved it and the trail of what happened.

A destructive plan shows its amber band, what will be lost and the raw change above the tabs, so
you read them before you decide.

## While a plan runs

A running plan shows where it is: "Step 3 of 5", the step in words and how long it has run. A
bar appears only when the running task itself reports a percentage, such as a backup's progress;
otherwise you see the time alone, never a made-up figure. The running step is open, and its
output follows the task log as it arrives.

## A step's output

Open a step to read what it wrote: the last 10 lines of its task log, with "Show all N lines"
for the rest. For a runbook's host command the step shows what the command wrote to standard
output and to standard error, each labelled, with its exit code. That output is for you, the
operator: it is already scrubbed of secrets, and it is never put in the plan or the audit trail.

## Read the outcome and the trail

After a plan is applied the page shows the "Outcome". The trail (time, actor, surface, tool,
target and outcome of each step taken) is in the History tab.

## Reboot after a patch

A patch does not restart the VM. If the result says a reboot is required, choose "Plan a reboot".
It is its own plan, approved on its own.
