---

number: 0073
title: Agent-authored fix pull requests: draft only, the forge's review is the gate
date: 2026-12-12
status: Proposed
tags: [architecture, agents, security, forge]
---

# ADR-0073: Agent-authored fix pull requests: draft only, the forge's review is the gate

## Context

Agents read the estate and propose plans, but a fix that lives in a repository (a config file, a
document, a pinned image or version) has no path except a person copying it by hand. Spec 072 gave
infra-plane the write side of a forge (`ForgeChangePort`) for an operator's runbook edits only
(ADR-0051). The product SPEC (sections 10 and 14.4) puts the forge's own review as the gate for
changes that live in a repository. Spec 117 (TASK-57) lets an agent open such a change.

## Decision

1. **One operation, draft only.** `forge_open_fix_pr` is a `record` operation open to an agent key
   and to an operator. It always opens a draft pull request and never merges or marks one ready.
   The forge's review is the gate; no infra-plane approval step stands in front of it.
2. **A separate repository list.** `IP_AGENT_PR_REPOS` lists the repositories a fix may target. It
   is not `IP_CHANGE_REPOS`: a repository open to runbook edits is not thereby open to agents.
   Unset, the operation refuses `unsupported`. Each agent key may carry `prRepos` that narrows the
   list for that key; saving a key with an entry outside the list is refused. Operators are held to
   the deployment list only. The credential is the existing `IP_GITHUB_TOKEN`.
3. **Paths an agent may never touch.** A constant in core, refused `forbidden` for every caller: a
   `.github/` directory, `.gitlab-ci.yml`, `.gitleaksignore`, and any file whose name starts with
   `.env`. CI configuration and secret files are out of reach. It is not configurable.
4. **Secret guard.** Each file's new content is scanned for secret shapes (private-key blocks,
   GitHub, AWS, Proxmox and infra-plane key tokens, bearer credentials, literal `password:` or
   `token:` assignments). A match is refused `invalid`, naming file and line, never the text. The
   existing redaction patterns (`redact.ts`) cover log scrubbing and are too narrow for files, so
   the scan has its own exported set that includes those shapes.
5. **A daily cap per key.** `IP_AGENT_PR_DAILY_MAX` (default 10, 0 is none) pull requests per agent
   key per rolling 24 hours, counted from the audit log, refused `rate-limited` with the time the
   next is allowed. Operators are not capped.
6. **Traceable.** An agent's pull request is titled `[agent] ...`, carries a trailer naming the key,
   the run and the context, and is audited with its repository, paths and run. A run page section
   and a Timeline item (`fix-pr.opened`) are read from the audit log.
7. **No live use without a go-ahead.** Opening a pull request from an agent against a real
   repository needs the operator's go-ahead first (wave-3 runbook W3-OC-3). CI and the demo use the
   fake forge.

## Consequences

- A prompt-injected or mistaken agent can open at most a bounded number of draft pull requests, only
  in repositories the operator listed twice (deployment and key), none touching CI or secret files.
- A person still reviews and merges; infra-plane holds no merge right.
- The daily cap counts settled audit entries, so two calls racing at the limit may both pass. The
  cap is a brake, not a security boundary; the forge's review is.
- Adds the `rate-limited` error code (HTTP 429) to the registry, a `prRepos` field to agent keys and
  one Timeline kind.
- Closing or withdrawing a pull request is done on the forge; there is no Undo.

## References

- Spec 117; ADR-0051 (knowledge capture and runbook changes), ADR-0070 (MCP auth gateway),
  ADR-0009 (gate writes at the tool), ADR-0013 (agents use revocable keys and cannot approve).
