---

name: plans
title: Plans
description: The Plans page: finding a plan by state or VMID, and opening it. Every change infra-plane makes is a plan.
kind: page
page: /plans
related: [plan-page, plans-and-approval, approve-a-plan]
---

# Plans

Every change infra-plane makes is a plan first: it states what will happen, you approve it, and
then it is applied ([[plans-and-approval]]). The Plans page lists them.

## Find a plan

The list opens on "Needs you": plans waiting for your approval, and approved plans that have not
run yet. The other tabs are "Running", "Finished", "Not run" (rejected, expired or invalid) and
"All". Only "Needs you" shows a number, how many plans are waiting on you. When nothing needs
you, the page opens on "All".

A row shows the plan's state, its title, its first fact, who proposed it and when. Hover the time
to see the exact moment. Choose a row to open the plan page ([[plan-page]]). To see one VM's
plans, enter its VMID and choose "Filter". A link with `?status=` (a state such as `pending`, or
a tab such as `finished`) opens that tab.

## Approve a plan

Open the plan, then follow [[approve-a-plan]].
