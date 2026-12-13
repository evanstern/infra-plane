---

number: 0126
title: A household status page for people who are not operators
date: 2026-12-13
status: Accepted
tags: [architecture, security, authorization, health]
---

# ADR-0126: A household status page for people who are not operators

Extends ADR-0100 (adds a role). It does not change decision 6 of ADR-0100 or any other decision in it.

## Context

People who live with the lab, and are not its operators, ask the same two questions: is the
thing I use working, and if it is slow, why. Today only an operator can answer, because every
page shows hosts, VMs, check names and errors. TASK-84 asks for a page those people can read.
The product design (SPEC section 12, question Q8) puts it at its own address in a minimal shell
with no top bar, listing the services a person uses, each up or not, in plain words.

Three questions were open. They are operator cards **W5-OC-1**, which are still open: this ADR
is built on the recommendations, and the orchestrator records the operator's answers. If an
answer differs, a new ADR supersedes the decision it changes.

## Decision

1. **Sign-in: the same OIDC sign-in and a new `household` role.** Household members sign in
   through the existing flow. ADR-0100's roles gain `household`: it may read the status page and
   nothing else (no estate, Inbox, Timeline, chat, plans or Settings). The role is a binding
   like any other (Settings, People and access, or the bindings file) and its scope is `all`,
   because it covers one fixed resource, `household-status`. A person admitted only by a
   `household` binding is admitted at sign-in. An agent key can never hold the role. The root loader
   redirects a household-only person to `/status` on the server, before any route loader runs;
   sign-in and sign-out paths are exempt. Under `IP_AUTHZ=legacy` there are no
   household members, since legacy knows only operators; the page still exists for operators.
2. **What it says: Working, Slow, Not working or Unknown, plus the operator's own words.** Each
   listed service shows one of four states derived from the Check family's rollup (TASK-66):
   `up` is Working, `flapping` is Slow, `down` is Not working, and `silent` or no checks is
   Unknown. A reason appears only from a short operator-written status note on the service (up to
   280 characters, with an optional expiry) or from the title of an open incident that names the
   service (TASK-70). Nothing else is shown: no host, address, VM id, check name or error text.
3. **Which services: the ones an operator marks.** The catalog entry gains an optional
   `household` block, `{ show, name?, description? }`. Only services with `show` appear, under
   the friendly name when one is given.

## What the page may reveal, and why

The page is a deliberate narrowing, not a filtered copy of the operator view. The household
service builds each row field by field from five inputs (the catalog block, the health rollup,
open incident titles, status notes, the clock) and the wire schema has no field for anything
else, so a future change cannot leak a host or an error by accident: it would fail the schema.
Free text reaches a household reader only when a person wrote it for that purpose (a note) or
wrote it as a title an operator chose to declare an incident under. Operators are told this where
they write both.

Why `flapping` is Slow: the Check family has no latency state. A check that keeps changing
between pass and fail is a service that answers but not reliably, which is what "slow" means to
a person using it. Why `silent` is Unknown and not Working: a monitor that stopped reporting
does not say the service is fine.

## Consequences

- Exposure is a decision, not a side effect. Nothing in this task binds a real person to
  `household`; the operator adds each one (open card W5-OC-2). The demo seeds one fake person.
- The role sits beside the ladder (owner, operator, viewer) rather than on it. A household
  binding does not make someone a viewer, and a viewer sees the page because every binding may.
- Status notes are records (`status-note`), set and cleared by operator-only record operations
  (`set_status_note`, `clear_status_note`) and the service page, each audited as a change. No
  agent tool reads or writes them.
- Incident titles are shown to household readers when an incident names a service. Titles should
  be written for that reader.
- A list read by a household person is refused, not filtered: `mayList` does not count a
  household binding.
