---

number: 0014
title: Ship an OCI image with an example Compose file
date: 2026-12-09
status: Accepted
tags: [deployment]
---

# ADR-0014: Ship an OCI image with an example Compose file

## Context

infra-plane runs on the infrastructure it manages, usually a homelab. Its operators already
run services as containers, often through Compose or a tool that drives it. ADR-0012 makes
infra-plane one Node process plus PostgreSQL.

## Decision

1. Each release publishes a multi-architecture OCI image (amd64, arm64) to the GitHub
   container registry. The image runs as a non-root user and holds no source, no development
   dependencies and no site data.
2. The repository ships `deploy/compose.yaml`: infra-plane plus PostgreSQL, configured only
   through environment variables and secret files.
3. The repository also ships `deploy/compose.demo.yaml` for evaluation and end-to-end tests. It
   adds the fake OIDC issuer and the fake hypervisor.
4. The image is configured only at run time: environment variables named `IP_*`, plus `*_FILE`
   variants for secrets. Nothing site-specific is baked in.
5. Database migrations run at start-up, before the server accepts requests. A failed migration
   stops start-up.

## Consequences

- Operators deploy infra-plane like any other service, including through their own automation.
- Other deployment forms (a Helm chart, a systemd unit) can come later from the same image.
- Start-up migrations make upgrades one step. A downgrade needs a database restore, so the
  release notes say when a release changes the schema.

## References

- ADR-0002 (no site data), ADR-0012 (stack).
