# Feature Specification: Sandbox port — fake and Proxmox LXC adapters, config check before a plan

**Spec:** 181 · **Card:** TASK-207 · **Created:** 2026-12-17 · **Status:** Ready

**Input:** ADR-0136 (sandbox port, closed by default, reaper, first job), ADR-0040 (drill-target
port shape: capabilities, lifecycle, leftovers, ID range), ADR-0127 (runtime layer), ADR-0133
(Cedar per tool; context), spec 173 (guard screens output), the stack deploy previews
(`packages/core/src/app/gate-stack.ts`: compose-diff, check-diff, dry-run), IaC plans (gate-iac)
and proxy-route plans (gate-network). Runbook checkpoint AP-OC-5: build and test against fakes; the
Proxmox LXC adapter runs against the real host only with the operator's approval in a live
session. Integration rules: adapters chosen in config, none on by assumption, a doc page per
adapter, zod config with doc-page errors, a fake.

## Outcome

Before a plan that changes configuration files is offered, the app can check the rendered files in
a throwaway sandbox (for example `docker compose config` or `terraform validate`) and show the
result on the plan as evidence. Sandboxes are closed by default, policed, audited and reaped.

## Decisions

- **D1. Port.** `SandboxPort` in `packages/core/src/ports/sandbox.ts`:
  - `kind`, `capabilities() → { network: "none" | "allow-list", maxCpu, maxMemoryMb, maxDiskMb,
    images: string[] }`.
  - `open(spec: { image, cpu, memoryMb, diskMb, network: "none" | { allow: string[] }, idleSec,
    labels }) → Sandbox { id, kind, image, openedAt, limits }`.
  - `exec(sb, argv, { cwd?, env?, timeoutSec, stdin? }) → { exitCode, stdout, stderr, timedOut,
    truncated }` (stdout/stderr each capped at 64 KiB by the adapter).
  - `putFile(sb, path, bytes, mode?)`, `getFile(sb, path) → bytes` (capped 1 MiB).
  - `close(sb)`, `listLeftovers() → SandboxRef[]` (everything this app opened, found by label/tag).
  - No method takes credentials; `env` values are plain strings the caller supplies and are never
    secrets (the service refuses names matching the secret-name pattern used elsewhere).
  - Contract tests `packages/core/test/contract/sandbox.contract.ts`, run by every adapter.
- **D2. Fake adapter** `packages/sandbox-fake`: in-memory filesystem; `exec` runs scripted
  handlers keyed by argv[0] (tests register `docker compose config`, `terraform validate` stand-ins
  that inspect the put files); deterministic ids; can simulate timeout and failure.
- **D3. Proxmox LXC adapter** `packages/sandbox-proxmox-lxc`: clones an unprivileged LXC from a
  configured template (`IP_SANDBOX_PROXMOX_TEMPLATE`, a vmid) on `IP_SANDBOX_PROXMOX_NODE` within
  `IP_SANDBOX_PROXMOX_VMID_RANGE` (like the drill range); sets cores/memory/rootfs size from the
  spec; network: none (no net device) or a bridge given by `IP_SANDBOX_PROXMOX_BRIDGE` with the
  allow-list enforced by the container firewall (`allow-list` only when that bridge is set); tags
  `infra-plane-sandbox`. `exec`/`putFile`/`getFile` run through the existing host-access SSH path to
  the node (`pct exec`, `pct push`, `pct pull`) with argv passed safely (no shell string). Uses the
  existing Proxmox API client/broker the hypervisor adapter uses. Tests run against the API fakes
  only; no real host calls in CI or locally (AP-OC-5).
- **D4. Config.** `IP_SANDBOX=fake|proxmox-lxc` (unset: no sandbox, no checks, nothing offered);
  `IP_SANDBOX_MAX_OPEN` (default 2), default limits `IP_SANDBOX_CPU` (1), `IP_SANDBOX_MEMORY_MB`
  (512), `IP_SANDBOX_DISK_MB` (2048), `IP_SANDBOX_IDLE_SEC` (600), `IP_SANDBOX_EXEC_TIMEOUT_SEC`
  (60); adapter keys above. zod-checked; errors name `docs/sandbox/<adapter>.md`; `fake` refused
  when NODE_ENV=production.
- **D5. Sandbox service** in core (`app/sandbox/service.ts`): the only caller of the port. Opens
  under policy: Cedar action `sandbox.open` in the `change` group with context `{ image, cpu,
  memoryMb, diskMb, network, purpose }`; base policy allows operators and the app's own check job
  (principal `system`) within the defaults, and denies agents unless a policy allows them. Tracks
  open sandboxes as `sandbox` records (id, adapter ref, purpose, opener, limits, openedAt,
  lastUsedAt, closedAt). Every open/exec/close is audited (argv, exit code, timing; never output
  beyond the excerpt). Exec output passes the guard at stage `tool_result` (origin `{ kind: "tool",
  id: "sandbox" }`) before it is stored or shown; a block replaces the excerpt with the guard's
  reasons. Excerpt cap 4 KiB.
- **D6. Reaper.** A scheduler tick every 5 minutes closes sandboxes idle past `idleSec` and any
  `listLeftovers()` entry with no open record (or a closed one), auditing each as
  `sandbox.reaped`. Start-up runs it once. An adapter error leaves an Inbox item
  `sandbox.leftover` naming the sandbox.
- **D7. Check recipes.** `IP_SANDBOX_CHECKS_FILE` (YAML, zod) lists recipes: `{ id, applies:
  { family: "stack" | "iac" | "proxy", runner?: string }, image, files: "declared" | "rendered",
  workdir, argv: string[], passExitCodes?: number[] (default [0]), timeoutSec? }`. Shipped
  examples (in docs, not on by default): compose (`docker compose config -q`), terraform
  (`terraform init -backend=false && terraform validate` as two execs), traefik dynamic file
  (a YAML schema check), nginx (`nginx -t -c ...`). No recipe = no check for that family.
- **D8. Plan evidence.** When a plan in a family with a recipe is built (stack deploy, IaC plan,
  proxy route change), the gate asks the sandbox service to run the recipe on the plan's rendered or
  declared files, as a new preview kind `sandbox-check` alongside the existing previews (same
  timeout and failure handling as other previews; a sandbox that can't open gives a failed preview,
  never a failed plan). Contracts: `planEvidenceSchema` entry `{ kind: "sandbox-check", recipe,
  passed, exitCode, excerpt, sandboxKind, ranAt, guard?: verdict }`. The plan page and the chat plan
  block show "Checked in a sandbox: passed" or "failed" with the excerpt behind a disclosure. A
  failed check shows a warning on the plan; approval still works (ADR-0136 decision 6).
- **D9. UI.** Settings > Runtime (or the section holding drills) gains a read-only Sandbox row:
  adapter, limits, open count, last reap. A "Sandboxes" list (open and recently closed, with
  opener, purpose, limits, a Close button for operators) on the same page.
- **D10. Docs.** `docs/sandbox/README.md` (what it is, closed by default, reaper, policy),
  `docs/sandbox/fake.md`, `docs/sandbox/proxmox-lxc.md` (template prep for an unprivileged
  container with the check tools installed, node/range/bridge, how to verify with a dry open),
  recipe examples, the runtime layer page, help note `docs/help/sandbox-checks.md` (wikilinked from
  INDEX and the plan help), ADR-0136 row in `docs/adr/README.md`. Placeholders only (vm 900 range
  such as 9000-9009, node `pve-demo`).

## Success criteria

- **SC1.** The fake and Proxmox LXC adapters (the latter against API fakes) pass the port's
  contract tests. (AC #1)
- **SC2.** A stack deploy plan with a compose recipe carries a `sandbox-check` evidence entry that
  shows passed for valid files and failed with the excerpt for invalid ones; the plan stays
  approvable. (AC #2)
- **SC3.** The reaper closes an idle sandbox and an untracked leftover, auditing both. (AC #3)
- **SC4.** Cedar denies `sandbox.open` for an agent by default and for limits over the defaults;
  a policy can allow it; decisions are audited with the requested limits. (AC #4)
- **SC5.** With `IP_SANDBOX` unset nothing runs and no preview is added.

## Out of scope

gVisor container (TASK-208) and Firecracker (TASK-209) adapters; agents running proposed commands
in sandboxes; network allow-lists beyond the LXC firewall.
