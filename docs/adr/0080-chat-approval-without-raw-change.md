---

number: 0080
title: Chat approval of a non-destructive plan without opening the raw change
date: 2026-12-12
status: Accepted (decision 5, "Apply stays a separate step", superseded by 0130)
tags: [architecture, assistant, approval, ui]
---

# ADR-0080: Chat approval of a non-destructive plan without opening the raw change

## Context

ADR-0022 decision 8 lets an operator approve a non-destructive plan in the chat plan block "once
its raw change has been opened". Spec 040 built that as a disabled Approve button with a reason
text until the raw change section is opened.

The operator tested this live on 2026-12-12 (card TASK-116), approving a non-destructive snapshot
plan, and no longer wants the condition, for two reasons:

1. The collapsed section already shows the first lines of the raw change, so for a small plan the
   whole change is visible before it is opened. The condition adds nothing.
2. It puts one more step between the request and the result. The operator wants to trust that the
   plan card states what was asked, and to open the raw change only as a check.

The operator also asked that the raw change be formatted for reading. Parameters were printed as one
line of JSON.

## Decision

1. **This ADR supersedes decision 8 of ADR-0022.** The other decisions of ADR-0022 stand.
2. **A non-destructive plan can be approved in the chat plan block directly,** whenever its status
   allows approval. Opening the raw change is not a condition.
3. **The raw change stays available, closed by default,** in the plan block and on the plan page.
4. **Destructive plans are unchanged.** A destructive plan is approved only on the plan page, after
   its acknowledgement step. The chat shows it compact with a link and no approve control. The
   operator said nothing about destructive plans, so the earlier rule stands.
5. **Approval stays the operator's own click.** The gate, not the guard, is the enforcement point
   (ADR-0009). Apply stays a separate step. Agents still cannot approve (ADR-0013).
6. **The raw change shows formatted, labelled values.** Parameters render as a list of labelled
   rows, one per key, in key order, instead of one line of JSON. The adapter's own command or diff
   shows verbatim, as before.

## Consequences

- One fewer step for a non-destructive approval in chat. The collapsed preview carries the weight
  of showing the change, so it must read on its own.
- The "open the raw change first" reason text and its test are removed. No server check existed;
  the condition was UI-only.
- ADR-0022 is not rewritten; its status line notes that decision 8 is superseded.

## References

- ADR-0022 (decision 8), ADR-0009, ADR-0013; spec 040; spec 093 (TASK-116).
