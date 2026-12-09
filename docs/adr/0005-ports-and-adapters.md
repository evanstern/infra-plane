---

number: 0005
title: Ports and adapters for every external system
date: 2026-12-08
status: Accepted
tags: [architecture, portability]
---

# ADR-0005: Ports and adapters for every external system

## Context

infra-plane talks to many systems that differ between sites and change over time:
hypervisors (Proxmox VE, libvirt, others with REST, JSON-RPC or GraphQL APIs), container
hosts, log and metric stores, DNS and reverse proxies, knowledge and context engines,
LLM providers and agent runtimes. Binding the core to any one of them would block both
adoption by other sites and replacement as tools come and go.

## Decision

- The core defines **ports**: small interfaces named for what infra-plane needs, not for any
  product.
- Each external system is reached through an **adapter** that implements a port.
- No core module imports a vendor SDK or speaks a vendor protocol directly.
- Initial ports: context sources (ADR-0007), LLM providers (ADR-0006), agent runtimes
  (ADR-0008). Infrastructure ports (hypervisor, container host, logs, DNS, proxy) are defined
  by the feature slice that first needs each.
- Out-of-process adapters (MCP servers, HTTP services) are preferred where the system already
  exposes one, following the out-of-process plugin precedent of Grafana and Terraform.

## Consequences

- Each port needs a contract test suite that every adapter must pass.
- Adapter capabilities differ; ports expose a `capabilities()` call so the core can degrade
  instead of failing.

## References

- Alistair Cockburn, "Hexagonal Architecture": https://alistair.cockburn.us/hexagonal-architecture/
- HashiCorp go-plugin (Terraform/Vault plugin model): https://github.com/hashicorp/go-plugin
