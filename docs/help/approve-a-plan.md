---

name: approve-a-plan
title: Approve a plan
description: How to read a plan, approve and run it in one press or approve it only, or reject it, on the plan page.
kind: task
page: /plans/:id
related: [plan-page, plans-and-approval, approve-a-destructive-plan]
---

# Approve a plan

You approve a plan yourself, on its page ([[plan-page]]). Nothing runs before you do.

## Steps

1. Open the plan from the [[plans]] page, or from the link the assistant gives.
2. Read it: the sentence and the facts at the top, then the tabs: the steps, any warnings under
   Checks, and the raw change under "Exactly what will run". Opening the raw change is not
   required, but it is one click away to check.
3. Choose "Approve and run" to approve the plan and run it in one press. Choose "Approve only"
   to approve it and run it later. If you disagree, choose "Reject".
4. If you chose "Approve only", the plan shows "Approved. Nothing has run yet." with a "Run now"
   button, and when the approval lapses. The same band shows in the chat block for the plan.

Approving and running are still two checked steps, each recorded on its own. If the state of the
target changed since the plan was made, the run is refused, the approval stands, and the band
says why; plan again.

## A destructive plan

A rollback or a delete shows "What will be lost" and needs one more step:
[[approve-a-destructive-plan]].

## Why

Every change is a plan first: [[plans-and-approval]].
