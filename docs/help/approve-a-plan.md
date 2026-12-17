---

name: approve-a-plan
title: Approve a plan
description: How to read a plan, approve and run it in one press or approve it only, or reject it, on the plan page.
kind: task
page: /plans/:id
related: [plan-page, plans-and-approval, approve-a-destructive-plan, guard]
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

## In the chat

The assistant's plan shows as a block: the plan's title and state, one sentence, the first three
facts ("2 more facts" opens the rest) and the buttons of its state. The foot links to the plan
page's tabs, including "Exactly what will run". A plan that is not destructive can be approved
and run from the block. After "Approve only", Run now in the block runs it, and the block shows
"Step 3 of 5" as it goes and the result when it is done. A destructive plan's block has no
buttons: it links to the plan page.

Approving and running are still two checked steps, each recorded on its own. If the state of the
target changed since the plan was made, the run is refused, the approval stands, and the band
says why; plan again.

## A plan the guard flagged

A plan the assistant proposed in a turn where the [[guard]] flagged something needs a full review.
Its chat block has no approve buttons, only "Open to review", and "Approve and run" and a runbook's
one-approval batch do not cover it. On its plan page the guard's reasons sit above the approve
control; read them, then approve there.

## A destructive plan

A rollback or a delete shows "What will be lost" and needs one more step:
[[approve-a-destructive-plan]].

## Why

Every change is a plan first: [[plans-and-approval]].
