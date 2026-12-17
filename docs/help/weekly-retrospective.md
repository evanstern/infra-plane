---

name: weekly-retrospective
title: Weekly retrospective
description: What the weekly retrospective reads, what it proposes in the Inbox, and why it never accepts anything on its own.
kind: concept
page: null
related: [inbox, snooze-or-dismiss-an-inbox-item, export-audit-spans, citations-and-sources, write-a-policy]
---

# Weekly retrospective

Once a week, if your deployer turned it on, infra-plane looks back over the audit log and proposes
things worth keeping. It files one Inbox item, "Weekly retrospective", that lists its proposals. If
the deployer has not enabled a miner, nothing runs and there is no item.

## What it reads

Only the audit log, for the last seven days by default, and only rows it has not read before. Each
row's hash is checked against the chain as it is read. If a row does not verify, the run stops, the
Inbox shows "Weekly retrospective stopped" under "Cannot wait", and nothing is proposed from that
log.

## What it proposes

Several kinds of proposal ship today.

- **Add knowledge about a topic.** Several questions on one topic were not answered from the
  sources. Accepting opens a research item in the Inbox that holds the questions and the sources
  searched. You write the knowledge; the retrospective does not.
- **Make an eval case.** An answer abstained although sources were found, or cited a source that did
  not support it; or a plan you rejected, or a call that policy or the guard refused. Accepting
  makes a draft eval case, the same as "Make eval case" on a conversation. You review and edit the
  draft before it joins a set.
- **Write down a lesson.** The same operation resolved the same alert several times in the window.
  Accepting opens the lesson review in Ask, prefilled and citing the audit rows. The lesson is
  written only when you confirm it there, and you can undo it.
- **Draft a runbook.** You ran the same sequence of operations by hand in several separate
  sessions. Accepting opens the Runbook change review in Ask, prefilled with a draft runbook that
  has the sequence as steps. Nothing happens on the forge until you confirm it there, which opens a
  draft pull request you review.
- **Policy hint.** A request was denied again and again, or a reversible plan was approved
  unchanged every time. Accepting only marks the hint as noted; no policy is written. The page shows
  a Cedar snippet to copy into your own policy file (see [[write-a-policy]]).

- **Remember a fact.** The audit log shows a stable pattern: the input you usually give an
  operation, an operation you keep declining, or when routine work happens. The proposal is a
  pending memory note that cites the audit rows. Accept and Dismiss are the note's Accept and Drop:
  you confirm the exact note once and can undo for 15 minutes. Nothing is remembered until you
  accept.

Each proposal lists the audit rows it rests on by number and short hash. Choose a row to see it on
the Audit page.

## Why it never accepts on its own

A proposal is only a proposal. Every one waits for you to choose "Accept" or "Dismiss", and accepting
needs one confirmation. A model may word a proposal's title and body, but only from facts the code
counted, such as the topic and how many questions; it never decides what is proposed and it never
reads the text of the rows. If no model is set for drafts, a fixed wording is used.

A proposal marked "Needs your review" has a source row from a conversation turn the guard marked as
untrusted, or its wording was flagged. For these there is no one-click accept: open the full preview
first, then accept.

## Reviewing

The Inbox item opens the review page. Each proposal shows what it noticed, with the audit rows it
rests on one click away, and Accept or Dismiss. To look right away instead of waiting for the week,
open Settings, Assistant, Weekly retrospective, and choose "Run now".

## Dismissing

A proposal you accept or dismiss is not proposed again for 90 days, unless the log now holds at least
twice the evidence it had then. Each run, accept and dismiss is itself an audit row, with the
finding's key and the row numbers it cites.

Where to turn it on: the deployer's guide is `docs/retrospective.md`.
