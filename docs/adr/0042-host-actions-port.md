---

number: 0042
title: Host-actions port, a separate patch account and a fixed patch script
date: 2026-12-12
status: Accepted
tags: [architecture, ports, hygiene, ssh, security, gate]
---

# ADR-0042: Host-actions port, a separate patch account and a fixed patch script

## Context

Host hygiene (ADR-0029) shows each VM's pending updates and says "patching is a later gated plan".
Spec 063 (TASK-104) is that plan. ADR-0029 settled that the host-facts port can never run anything
but its fixed read-only collector, so a write cannot be added to it. Patching changes a VM's disk
state, so under ADR-0041 it is a risky action and the guard takes a safety snapshot first. ADR-0009
requires every write to be gated at the tool.

Two answers are settled for now (spec 063, "Operator answers"): patching uses a separate account and
key, held in the operator's vault and supplied through deployment configuration, and sudo lets that
account run one fixed script and nothing else; and there are no patch windows, so a patch applies
when the operator approves and applies it.

## Decision

1. **A `HostActionsPort` with one write.** `capabilities()` names the actions (`patch`, with scope
   `all` or `security`), `targets()` lists the hosts it can act on, each placed on an inventory entity,
   and `patch(target, {scope}, deadline)` runs the patch and returns its result: the outcome, the
   packages changed (name, from version, to version), whether a reboot is now required, and the last
   lines of the package manager's output, bounded and redacted. The port has no other operation, so it
   can never run an arbitrary command. A package manager that fails is a result (`outcome: "failed"`),
   not an error.
2. **The five error words.** An adapter throws only `HostActionsError` carrying `unreachable`,
   `unauthorized`, `host-key-mismatch`, `timeout` or `unsupported`, with a message it wrote itself,
   never a client or host string, a credential or a key.
3. **A separate patch account, never the read-only one.** The hygiene account stays read-only
   (ADR-0029). Each target in the hygiene hosts file may add `patch: {user, identityEnv}`; the key is
   named by an environment variable and never written in the file, and an unset variable refuses
   start-up by its name. A target without `patch` cannot be patched.
4. **The SSH adapter runs one fixed command.** It logs in as the patch account and runs
   `sudo -n /usr/local/libexec/infra-plane-patch <all|security>`. The scope is checked against those
   two words before it reaches a command line, and a test proves the adapter can send no other command.
   Host keys are strict, as in ADR-0029: a missing entry or a different key is `host-key-mismatch`,
   never trusted on first use.
5. **A fixed patch script, shipped and documented.** The script is a constant in the adapter and is
   printed in `docs/host-hygiene.md`; a test keeps the two equal and asserts it runs no reboot, no
   network command, no removal and writes only to its own temp directory. On apt it runs
   `apt-get update`, then `apt-get --with-new-pkgs upgrade` for `all`, or `apt-get --only-upgrade
   install` of exactly the upgradable packages from a security origin for `security` (the rule the
   collector uses to count them, so the plan's list and the patch agree, with no extra package
   needed). On dnf it runs `dnf -y upgrade`, with `--security` for `security`. Both run
   non-interactively, never reboot and never remove a package on purpose. The output is a versioned
   result whose package-manager lines are prefixed, so no line can forge a header; a different version
   number is `unsupported`.
6. **`host.patch` is a plan kind in its own family.** The target is a VM (`vm:<vmid>`, or `vmid`); a
   node is refused, because the guard needs a VM to snapshot, so nodes are patched by hand. Plan time
   collects fresh read-only facts and lists the pending packages in scope; the plan is refused when
   none are pending and when the target has no patch config. The fingerprint is a hash of the pending
   set in scope, so a different set at apply time is drift. The steps are `host.patch`, then
   `hygiene.recollect` (a read-only collection that stores fresh facts); the re-collection still runs
   after a failed patch, to show what it left.
7. **Risky, not destructive.** `RISKY_ACTIONS` marks `host.patch` true, so the gate's guard
   (ADR-0041) puts the safety snapshot in front, as it does for rollback; the family does not know
   about it. The plan is not destructive: the snapshot is the undo. Approval is operator-only like
   every plan, and an agent can propose a patch plan but never approve one.
8. **Reboot stays separate.** The outcome records the changed packages and whether a reboot is
   required, from the script or from the fresh facts. The plan page then offers "Plan a reboot", an
   ordinary `vm.reboot` plan that the operator approves on its own. A patch never reboots.
9. **Fakes for the demo and tests.** `host-fake` serves patching over the same fake hosts as the
   facts: a successful patch clears the pending updates it covered, so a re-collect shows the change.
   Its fixtures are a VM that patches cleanly, one that then needs a reboot, one whose package manager
   fails and one that is unreachable. `host-ssh` is proven in CI against recorded outputs of apt and
   dnf runs (success, partial failure, reboot required). A patch on a real host needs the operator's
   go-ahead.

## Consequences

- A deployment gets patching only by installing the script and a sudoers line on each VM and adding
  a `patch` entry; reading is unchanged without them.
- The patch key is a second secret to hold. Its account can run one root-owned file and nothing else,
  and that file takes two arguments.
- A node shows pending updates but cannot be patched from infra-plane until the guard can protect a
  node another way.
- A package manager that dies partway leaves the host as the package manager left it. The safety
  snapshot stays for rollback; nothing is retried.
- The script text must be installed on every patched host and upgraded when its format number
  changes.
- Adding another package manager or transport is a change to the script (a new format number) or a
  new adapter that passes the shared contract suite, with no core change.

## References

- ADR-0005 (ports and adapters), ADR-0009 (gated writes), ADR-0029 (the facts port), ADR-0041 (the
  risky-action guard), ADR-0002 (no site data).
- `specs/063-vm-patching/spec.md`; `docs/host-hygiene.md`, "Patching".
