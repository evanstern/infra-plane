---
id: TASK-41
title: 'Expiry watch: TLS certificates, domains, VPN node keys and tunnels'
status: To Do
assignee: []
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-11T02:42:00Z'
labels:
  - placeholder
  - roadmap
  - slice
milestone: m-0
dependencies:
  - TASK-38
  - TASK-68
ordinal: 40000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** Nothing expires by surprise. The operator sees what expires next and is notified ahead of time.

**Scope (from the design research feature map):**
- TLS certificate and domain expiry watch (H5).
- VPN node and key expiry, tunnel health (H6).

**Builds on:** the scheduler (TASK-38) and alert routing (TASK-68).

**New ports or adapters:** probes for certificates and domains; a VPN provider adapter.

**Open questions for the spec:**
- Notice windows and who is told.
- Which write action belongs here, for example renewing a certificate.

**Readiness:** needs a new component first.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).
<!-- SECTION:DESCRIPTION:END -->
