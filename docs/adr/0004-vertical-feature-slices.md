---

number: 0004
title: Deliver in vertical feature slices
date: 2026-12-08
status: Accepted
tags: [process, scope]
---

# ADR-0004: Deliver in vertical feature slices

## Context

A common approach is to ship a read-only "v1" and add write actions later. That staging tends
to leave every feature half-finished and defers the hardest design work (approvals, audit,
rollback) until it is expensive to change.

## Decision

- There is no "v1 scope". Features are sliced off one at a time.
- Each slice is done in full when its turn comes: UI, API, MCP tools, write actions with
  their approval gate (ADR-0009), audit and documentation.
- Each slice is one Backlog.md task, specified with Spec Kit, and lands as one pull request.

## Consequences

- The approval-and-audit path is built with the first slice that writes anything, not
  retrofitted.
- Breadth grows slowly; depth is complete at each step.
