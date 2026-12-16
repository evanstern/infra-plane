---

task: TASK-158
title: Declutter, phase 4 — an Estate page is a brief, what needs you, and fewer tabs
date: 2026-12-16
status: Decided
decided-by: operator
---

# The Estate entity page, settled on the VM

This is a product design decision, not an architecture decision, so it is not an ADR. It follows
the records of phases [1](task-158-declutter-plan-runbook.md),
[2](task-158-declutter-plans-elsewhere.md) and [3](task-158-declutter-automation.md).

## Decision

From phase 4, design round 1 ([brief](../design/declutter/phase-4/round-1/BRIEF.md),
[mock-up](../design/declutter/phase-4/round-1/index.html)) the operator confirmed the design as
drawn, with all four questions as recommended (decision card, 2026-12-16).

**The head of an entity page**

- A brief: the name and the state, one sentence built from the entity's data, three key facts.
  For a VM the facts are CPU, memory and disk, each with a small bar.
- What is rarely needed is one click away: the VMID, the uptime, the lock. A lock shows in the
  head only when there is one.
- "Needs you": the entity's open Inbox items. Absent when there are none.

**The Backups tab**

- One sentence: whether it is backed up and how often, the last backup and its size, when a
  restore was last proved.
- One list. A backup is its time and size, marked when a restore of it was proved. It opens to
  where it is stored, its file name, the store's check, and its restore proof with the checks.
- Closed by default, one click away: what a drill checks, the schedule's details, the form to
  record a restore done by hand.

**The Overview tab of a VM**: what runs here, one line each; the disk as one line that opens to
its chart. The State card and the "Check this VM" card go.

## The four answers

| #   | Question                                                               | Answer                                                                                      | What it changes                              |
| --- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | -------------------------------------------- |
| Q1  | Console and an Actions menu in place of six buttons?                   | Yes. Every action is still a plan at the gate                                               | The entity head's actions                    |
| Q2  | Five tabs and a More menu, with a dot where something needs attention? | Yes. Which five is a list per kind. For a VM: Overview, Backups, Snapshots, Changes, Health | The entity tab bar. Tab routes do not change |
| Q3  | One list of backups, each opening to its restore proof?                | Yes. A proof belongs to the backup it proved                                                | The Recent backups and Restore proofs tables |
| Q4  | Is "Run a restore drill" the main button of the Backups tab?           | Yes, with "Back up now" beside it                                                           | The tab's buttons                            |

## What stays as built

- The estate tree, the breadcrumb, the tab routes and their deep links.
- Which tabs exist for an entity: a tab with nothing behind it stays hidden.
- Every action is a plan: plan, approve, apply.
- The faults found on these pages in the live test are separate bug cards on main.

## What the build inherits

Each card is specified at sweep time against the phase 4 mock-up.

| Card     | Builds                                                                        | Needs first |
| -------- | ----------------------------------------------------------------------------- | ----------- |
| TASK-185 | The entity head: the brief, "Needs you", Console and the Actions menu (Q1)    | —           |
| TASK-186 | The entity tabs: the most used, a More menu, the attention dot (Q2)           | —           |
| TASK-187 | The VM Overview: what runs here, the disk in one line                         | TASK-185    |
| TASK-188 | The Backups tab: one sentence, one list of backups with their proofs (Q3, Q4) | —           |

## Next

Round 2 of phase 4: the node, stack, service and share pages in the same shape.
