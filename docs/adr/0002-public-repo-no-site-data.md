---

number: 0002
title: Public repository with no site-specific or personal data
date: 2026-12-08
status: Accepted
tags: [security, portability]
---

# ADR-0002: Public repository with no site-specific or personal data

## Context

infra-plane is built first for one operator's homelab but is meant to be adoptable by other
small self-hosted estates. A management plane naturally accumulates hostnames, addresses,
credentials, inventory and notes about the site it manages. If any of that lands in the code,
the project can neither be public nor portable.

## Decision

- The repository is public.
- It contains no personal data and no site-specific values: no real hostnames, IP addresses,
  people's names, credentials, inventory or notes.
- Site-specific values live only in deployment configuration (outside this repository) and in
  the knowledge sources and repositories the system reads at run time.
- Examples, fixtures and tests use placeholders such as `example.internal` and RFC 5737
  documentation addresses (`192.0.2.0/24`).

## Consequences

- Every site-specific behaviour has to be expressed as configuration or as an adapter, which
  reinforces ADR-0005.
- Contributors need a check before pushing; a secret and personal-data scan belongs in CI.
- Local, private context for maintainers lives in gitignored files (e.g. `CLAUDE.local.md`).

## References

- RFC 5737, IPv4 Address Blocks Reserved for Documentation: https://www.rfc-editor.org/rfc/rfc5737
