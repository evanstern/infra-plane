---

name: sandbox-checks
title: Sandbox checks
description: What "Checked in a sandbox" on a plan means, how to read the excerpt, and where to see and close open sandboxes.
kind: concept
page: null
related: [plan-page, approve-a-plan, guard, settings]
---

# Sandbox checks

When your deployment has sandboxes on (`IP_SANDBOX`), a plan that changes a stack, an IaC target or
a proxy route can carry a check that ran in a throwaway sandbox: for example the compose file was
read by `docker compose config`. The sandbox has no credentials and no network by default, and it is
closed when the check ends.

## On the plan

The [[plan-page]] shows the result on its Checks tab, and the chat plan block shows it too:

- **Checked in a sandbox: passed** or **failed**, with the recipe and the exit code.
- **Output** opens the excerpt, at most 4 KiB, after secrets were redacted and the [[guard]] read it.
  If the guard blocked the output, its reasons are shown instead.
- **Not checked in a sandbox** means no sandbox could be opened. The plan is not failed by this; the
  check is evidence, and you decide in [[approve-a-plan]].

A plan with no recipe for its family shows nothing.

## In Settings

[[settings]] > Sandbox shows the adapter, the limits, how many are open and when the reaper last ran,
and lists open and recently closed sandboxes with who opened them and why. **Close** closes an open
one. A sandbox that could not be closed also appears in the Inbox as a leftover until the reaper
closes it.
