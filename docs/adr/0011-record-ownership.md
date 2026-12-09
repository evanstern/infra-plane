---

number: 0011
title: One owning store per record type, transferable by handover
date: 2026-12-09
status: Accepted
tags: [architecture, knowledge, records]
---

# ADR-0011: One owning store per record type, transferable by handover

## Context

infra-plane creates primary records of its own:

- **Raw records:** audit entries, plans and approvals, incident timelines, answer records
  (ADR-0007, ADR-0010) and agent reports.
- **Durable knowledge:** lessons learned, decisions and runbook changes.

Operators may already run a context engine that they want as the central home for their
knowledge, and engines differ in what they can store. A typical engine holds these records
only as free-text notes today, and may gain first-class record types later.

Copying records into a context engine as published summaries would create a second source of
truth. It would also let infra-plane later cite its own earlier summaries as if they were
independent evidence. Building a dedicated knowledge store only for infra-plane would
duplicate work that belongs to context engines.

The overriding constraint is that no record lives in more than one source of truth.

## Decision

1. **infra-plane defines the record types.** Each type has a versioned schema in the core:
   audit entry, plan, approval, incident timeline, answer record, agent report, lesson,
   decision. A store adapter maps a schema onto what its engine offers natively.
2. **A record-store port, separate from the context-source port (ADR-0007):**
   - `put(record)`, or `append(record)` for append-only types.
   - `get(id)`.
   - `query(type, filter, page)`, filtering by time range and by attributes such as actor
     and target.
   - `capabilities(type)`: whether the store can be append-only, transactional with
     conditional writes, and enforce retention for that type.
   - `export(type, cursor)` and `import(records)`, used only for handover.

   A store may implement both ports. Its records are then also a context source that answers
   can search and cite.
3. **Each record type has exactly one owning store at any moment.** A routing table in
   deployment configuration assigns the owner. Different types may be owned by different
   stores, so any engine, or a combination, can be used.
4. **A built-in store owns every type that no configured engine can hold yet.** infra-plane
   ships a PostgreSQL record store adapter that implements both ports. It is an adapter like
   any other, not a privileged part of the core.
5. **A store may own a type only if it declares the capabilities the type requires:**
   - **Plans and approvals** require transactions with conditional writes and read-your-writes
     consistency. The write gate (ADR-0009) refuses to apply unless it can confirm an approval.
   - **Audit entries** require append-only writes. infra-plane computes a hash chain inside
     each entry, so tamper evidence does not depend on the store.
6. **Handover moves a type between stores without dual writes:**
   1. Pause writes of that type.
   2. Export every record from the old owner.
   3. Import the records into the new owner.
   4. Verify counts and content hashes.
   5. Switch the routing table.
   6. Delete the records from the old owner.
   7. Resume writes.

   If verification fails, discard the import and keep the old owner.
7. **Store-independent record ids.** Every record has a URN, for example
   `urn:infra-plane:audit:<uuid>`. Each adapter maps the URN to its engine's native id.
   Citations and links between records use the URN, so they survive a handover.
8. **Durable knowledge is born in its final home:**
   - **Lessons and decisions** are written directly to the configured knowledge engine, after
     operator approval through the plan → approve → apply gate (ADR-0009). They are never
     drafted into another store first.
   - **Runbook changes** for files kept in git become a proposed pull request against that
     repository through a version-control adapter. Git stays the original, and engines that
     index the repository pick the change up.

## Consequences

- No record exists in two sources of truth, including during a handover.
- infra-plane never cites a copy of its own records. It reads each record from the record's
  owning store.
- An engine can take over record types one at a time as it gains capabilities. The gaps each
  engine must close become concrete feature requests: typed records with external ids,
  time-range queries, append-only kinds, bulk export and import, and conditional writes.
- Handover pauses writes of one type briefly. A type's history moves as a whole.
- Plans and approvals stay in a transactional store unless an engine offers conditional
  writes.

## References

- ADR-0007 (query sources in place), ADR-0009 (gate writes at the tool), ADR-0010 (citations).
- Crosby & Wallach, "Efficient Data Structures for Tamper-Evident Logging", USENIX Security 2009:
  https://www.usenix.org/legacy/event/sec09/tech/full_papers/crosby.pdf
