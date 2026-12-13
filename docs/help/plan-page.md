---
name: plan-page
title: Plan page
description: One plan's page: its target, steps, warnings, outcome and trail, and the Approve, Reject and Apply buttons.
kind: page
page: /plans/:id
related:
  - approve-a-plan
  - approve-a-destructive-plan
  - plans-and-approval
---

# Plan page

The plan page shows what a plan will do: the target, the steps, any warnings and the raw change.
This is where you approve it: [[approve-a-plan]]. A destructive plan has one more step:
[[approve-a-destructive-plan]].

## Read the outcome and the trail

After a plan is applied the page shows the "Outcome" and a "Trail" table: time, actor, surface,
tool, target and outcome of each step taken.

## Reboot after a patch

A patch does not restart the VM. If the result says a reboot is required, choose "Plan a reboot".
It is its own plan, approved on its own.
