---

number: 0001
title: Record architecture decisions
date: 2026-12-08
status: Accepted
tags: [process]
---

# ADR-0001: Record architecture decisions

## Context

infra-plane begins with a design phase in which a set of architecture decisions was made
before any code existed. Those decisions must outlive the conversations that produced them
and must be reviewable by anyone who adopts the project.

## Decision

Record each architecture decision as an ADR in `docs/adr/`, in the format described in
`docs/adr/README.md`. Track work on the Backlog.md board in `backlog/`; a task that implements
or revisits a decision links its ADR.

## Consequences

- Decisions are reviewable in pull requests like code.
- Changing a decision means writing a superseding ADR, which keeps the history visible.

## References

- Michael Nygard, "Documenting Architecture Decisions" (2011):
  https://cognitect.com/blog/2011/11/15/documenting-architecture-decisions
