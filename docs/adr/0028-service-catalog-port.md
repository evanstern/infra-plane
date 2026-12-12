---

number: 0028
title: Service-catalog port, with Akashic as the first adapter
date: 2026-12-11
status: Accepted
tags: [architecture, ports, catalog, akashic, services]
---

# ADR-0028: Service-catalog port, with Akashic as the first adapter

## Context

infra-plane knows VMs, stacks, workloads, checks and backups, but not the **service** the operator
thinks in: what it is for, where it runs, which documents describe it, and whether a backup is
expected. Those facts need a home (spec 046, TASK-46). The operator answered where they live
(2026-12-11, Q6): per-service facts sit behind a service catalog port, and "For my purposes the
port's adapter can simply write and read to/from Akashic."

ADR-0005 requires a port for every external system. ADR-0011 gives each record type one owning
store: the owner of a catalog entry is the catalog adapter's store, not infra-plane's database.
ADR-0022 classifies a write that changes only a record as a `record` effect, operator only and
audited. ADR-0026 set the runtime-neutral rule for the whole product; ADR-0002 keeps site data
out of the repository.

## Decision

1. **One `ServiceCatalogPort`**: `capabilities()` (`write`), `list`, `get`, and `put` with
   optimistic concurrency (a `version`; null means create). Entries are neutral nouns: name,
   purpose, placement, document references, backup expectation, notes. Nothing in the core, the
   API or the pages names a store.
2. **Akashic is the first adapter** (`catalog-akashic`), per the operator's answer: one curated
   knowledge entry per service, tagged for the catalog, whose body carries a fenced
   `infra-plane-service` block that the adapter parses back. It adds an "about" relation to the
   matching Compose service resource when Akashic has one. It reuses the MCP client of
   `source-akashic` and the Akashic connection settings already configured for Q&A.
3. **A file adapter** (`catalog-file`) serves tests and the demo; an IaC-repository adapter can
   come later with no core change. Both pass one contract suite.
4. **Concurrency of the Akashic adapter is check-then-write.** Akashic's `update_knowledge` has no
   compare-and-set, so `put` re-reads the entry, refuses with `Conflict` when the stored version
   differs from the expected one, then writes version + 1. Two writers inside the gap between the
   read and the write can both succeed. This is accepted for one operator and stated here so
   nobody mistakes it for atomic. The file adapter writes by rename and checks the version
   inside one process.
5. **Catalog writes are record writes** (ADR-0022): operator only, audited, version-checked.
   Agents read the catalog; they cannot write it. There is no delete in this card.
6. **Entries that cannot be read are reported, not guessed at**: an entry with no parseable block,
   or a name shared by two entries, is listed as unreadable with its source id and a reason.
7. **The catalog source and its credentials come from deployment configuration**, never the
   repository (ADR-0002). With no catalog configured the feature shows today's estate.
8. **Adapters throw only `PortError`** with `Unreachable`, `Forbidden`, `Invalid`, `NotFound`,
   `Conflict`, `Exists` or `Unsupported`; a credential never appears in a message.

## Consequences

- Replacing the Akashic adapter with the file adapter changes no file outside the adapter packages
  and the composition root.
- Akashic stays the owner of the text; infra-plane keeps a cached read and a read time, not a copy
  of record (ADR-0011).
- A write made while another is in flight can be lost (decision 4); the audit log shows both
  attempts.
- Tests never contact a real Akashic: the adapter is tested against an in-process fake MCP server
  shaped from Akashic's own tool definitions.

## References

- ADR-0005 (ports and adapters), ADR-0011 (record ownership), ADR-0022 (effect classes),
  ADR-0026 (runtime-neutral rule), ADR-0002 (no site data), ADR-0021 (contracts and error codes).
- `specs/046-entity-pages-coverage/spec.md` (Input: the operator's Q6 answer), `research.md` R1
  and R2.
