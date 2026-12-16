---

task: TASK-158
title: Declutter, phase 5 — a report opens on what needs you and says it in words
date: 2026-12-16
status: Decided
decided-by: operator
---

# The Estate reports, settled on the Backups report

This is a product design decision, not an architecture decision, so it is not an ADR. It follows
the records of phases 1 to 4 (`task-158-declutter-*.md` in this folder).

## Decision

From phase 5, design round 1 ([brief](../design/declutter/phase-5/round-1/BRIEF.md),
[mock-up](../design/declutter/phase-5/round-1/index.html)) the operator confirmed the design as
drawn, with all three questions as recommended (decision card, 2026-12-16).

A report is:

1. **One sentence** with the count that matters: how many are in order, how many need the
   operator.
2. **Two tabs, Needs you and All.** The page opens on Needs you. With nothing to act on, the tab
   says so and the page opens on All.
3. **Rows that say what is wrong in words**, built from the subject's flags, and that open the
   subject's own page.

## The three answers

| #   | Question                                                                             | Answer                                                                                             |
| --- | ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| Q1  | Does a report open on "Needs you", with every subject one tab away?                  | Yes                                                                                                |
| Q2  | Is a Backups row the subject, its last backup and its restore proof?                 | Yes. The store's check and the schedule are on the subject's Backups tab. The kind is the icon     |
| Q3  | Do the other reports take the same shape without a round each? Does the matrix stay? | Yes to both. Health, Storage, Drift, Hygiene and Expiry follow; the coverage matrix stays as built |

## What stays as built

- The coverage matrix on the Estate page: the one place built to show everything at once.
- What each report reads and how it flags a subject.
- A source that is down shows as an alert on its report.

## What the build inherits

| Card     | Builds                                                                        | Needs first |
| -------- | ----------------------------------------------------------------------------- | ----------- |
| TASK-190 | The Backups report: the sentence, Needs you and All, three-part rows (Q1, Q2) | —           |
| TASK-191 | Health, Storage, Drift, Hygiene and Expiry in the same shape (Q3)             | TASK-190    |

## Next

Phase 6 of the run-through ([PHASES.md](../design/declutter/PHASES.md)): Settings and admin.
