# Research: spec 058

## R1. Runners and previews (operator, 2026-12-12)

Config-selected runners; each declares its previews. Compose-diff is computed in core from the
desired-state source, so every runner gets it when the source can serve revisions; check-diff and
dry-run come from runners that support them.

## R2. Revisions

The iac-dir adapter reads `.git/HEAD` (and packed refs) to name a revision when its root is a git
checkout, and serves old file content with `git show <rev>:<path>` run as an argument vector. When
the root is not a checkout, the revision is a SHA-256 over the stack's files and old revisions are
unavailable (rollback disabled with the reason). No file content is stored in infra-plane.

## R3. Execution safety

Commands are argument vectors with `{host}`, `{stack}`, `{revision}` substituted per element; no
shell. Environment for the child is an allowlist from config. Deadline per deploy (default 15 min)
kills the process group. Exit code and the last structured event decide the outcome.

## R4. Streaming

Reuse the gate's task-log stream (built for hypervisor tasks): the runner's `onEvent` appends
lines to the plan's task log; the plan page already follows it. Ansible JSON events come from the
`ansible.posix.json` / `ansible.builtin` callback when configured (`ANSIBLE_STDOUT_CALLBACK`),
otherwise plain lines.

## R5. Drift guard

Fingerprint = declared revision at plan time + running image refs of the stack (spec 044). Apply
refuses if either changed, per ADR-0009.
