---

name: plans-and-approval
title: Plans and approval
description: The idea behind every change in infra-plane: a plan states what will happen, you approve it, then it is applied. Read it to learn why nothing runs on its own.
kind: concept
page: null
related: [approve-a-plan, approve-a-destructive-plan, plan-page, assistant]
---

# Plans and approval

Every change infra-plane makes is a plan first. A plan states the target, the steps and any
warnings. You approve it yourself, then you apply it. Approving and applying are separate checked steps; a plan that is not destructive can do both in one press, "Approve and run".

- The assistant and agents may propose a plan; they never approve or apply one.
- A destructive plan needs the loss acknowledged and is approved only on the plan page.
- Every approval screen shows the raw change, or links to it (the chat block's "Exactly what will run"), read from the stored plan and not from anyone's summary of it. Approving sends the version you saw, so a plan that changed since is refused.
- If the target changed since the plan was made, apply is refused and you plan again.

How to do it: [[approve-a-plan]], [[approve-a-destructive-plan]]. Where it is done: [[plan-page]].
The list of all plans: [[plans]].
