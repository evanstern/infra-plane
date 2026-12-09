---

number: 0003
title: Build the product layers; reuse low-level infrastructure
date: 2026-12-08
status: Accepted
tags: [scope]
---

# ADR-0003: Build the product layers; reuse low-level infrastructure

## Context

Mature open-source tools each cover a slice of this problem: Semaphore, Komodo and Portainer
wrap deployments; VictoriaLogs and Loki store logs; Onyx and RAGFlow do retrieval with chat;
HolmesGPT investigates incidents. One option is to put a single UI over a composition of them.
The other is to build the product layers directly.

## Decision

- Build infra-plane's own UI, API, MCP server, knowledge layer and agent tooling.
- Use third-party components for low-level infrastructure — databases (PostgreSQL), vector
  search, log stores, collectors — and wherever an existing technology clearly helps.
- Integrate existing tools through adapters (ADR-0005) rather than embedding or forking them.

## Consequences

- More code to write and maintain than a pure composition; in exchange, one coherent
  data model, permission model and audit trail across features.
- Each low-level dependency is chosen per feature slice (ADR-0004), with its reason recorded.
