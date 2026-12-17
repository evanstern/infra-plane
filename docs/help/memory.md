---

name: memory
title: Memory
description: What the Memory page holds, why a note waits for you before it is remembered, and how to accept, drop, renew and undo.
kind: concept
page: null
related: [inbox, assistant, guard, settings, citations-and-sources, weekly-retrospective]
---

# Memory

Memory is a short list of notes the assistant may use in later conversations, such as why a share is
read-only or what to restart after an update. It is off until your deployer turns it on
(`IP_MEMORY`); with it off, the page says so and the assistant is not offered the tool.

## A note is yours to accept

The assistant can only **propose** a note. It is filed as pending and nothing is remembered until you
accept it. A pending note is never quoted or cited in an answer. Your pending notes appear in the
[[inbox]] as "Memory note" items, and on the Memory page under Pending.

- **Accept** shows you the exact note first and asks once. After you confirm, **Undo** stays for 15
  minutes.
- **Drop** deletes the note. Undo restores it as pending for 15 minutes.
- **Renew** gives an accepted note another full lifetime. Accepted notes expire (180 days unless your
  deployer set another); an Inbox item lists the ones expiring in the next two weeks. To let one
  go, do nothing.

## Needs your review, and blocked

A note proposed in a turn the [[guard]] tainted, or flagged by the guard, says **Needs your review**.
Open it on the Memory page to read the full note, the guard's reasons, the conversation and the audit
rows it cites. Accept appears only after you open it. A note the guard **blocked** can only be
dropped.

## Add a note yourself

On the Memory page, under Pending, "Add a note" files your own note, which you then accept like any
other.

## Where answers use it

An accepted note is a source like a document: the assistant cites it in an answer with a link back to
the note (see [[citations-and-sources]]). Settings > Assistant > Memory shows where the notes are kept
and how many there are in each state; see [[settings]].
