---

name: create-a-schedule
title: Create a schedule
description: How to make a job run again and again on a schedule, from the Automation page: title, job, how often it repeats.
kind: task
page: /agents
related: [agents, schedules-vs-agents]
---

# Create a schedule

A schedule runs a job on a repeat. It is made on the [[agents]] page.

## Steps

1. Open the Automation page and find the "Schedules" section.
2. Choose "New schedule".
3. Fill in "Title".
4. Choose a "Job", for example checking every source.
5. Under "Repeats" choose one of:
   - "Every N minutes, hours or days": set "Every" and "Unit".
   - "Daily at a time": set "At".
   - "Weekly on a day": set "Day" and "At".
6. Choose "Create schedule".

Times are in the deployment's time zone.

## Add the weekly digest

If no digest schedule exists, the page suggests "Weekly digest — Mondays 07:00". Choose "Add" to
create it. It writes a report of what changed, failed, drifted or is unverified.

## After it exists

Each schedule row shows one button, "Run now" (or "Resume" when paused), and a "More actions" menu with "Edit", "Pause" and "Delete": see
[[agents#Edit, pause or delete a schedule]]. How a schedule differs from an agent run:
[[schedules-vs-agents]].
