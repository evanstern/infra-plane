# D. Plans

Every change is a plan: proposed, read, approved by a person, applied as a separate checked step.
The use cases here are the plan mechanics, then each kind of change the owner can make.

## UC-D01 Read and approve a plan

Actors: Owner; any proposer
Goal: "Know exactly what will happen, then let it happen."
Before: A plan is pending.

Scenes:

- **S1 Approve and run (main).**
  1. Owner opens the plan (`/plans/<id>`): title, state, who proposed it, when it expires, one
     sentence, a few facts.
  2. Owner reads the tabs: Steps, Checks, Exactly what will run (raw change, pretty JSON), What it
     touches (blast radius), History.
  3. Owner chooses "Approve and run". The page shows "Step n of m", the step in words, the elapsed
     time, a bar only when the task reports a percentage, and the running step's output as it
     arrives.
  4. The Outcome shows; History has the trail (time, actor, surface, tool, target, outcome).
- **S2 Approve only, run later.** "Approve only" shows "Approved. Nothing has run yet." with "Run
  now" and when the approval lapses. "Run now" runs it.
- **S3 Reject.** "Reject" ends it; it moves to "Not run".
- **S4 Target changed since planning (failure).** The target changed (a VM stopped out of band);
  apply is refused, the approval stands, the band says why; Owner plans again.
- **S5 Plan changed since viewed (failure).** The stored plan changed after the page loaded;
  approving sends the version seen and is refused.
- **S6 Plan expired.** A plan past its expiry cannot be approved; it shows under "Not run".
- **S7 Step output.** Owner opens a finished step: the last 10 lines of its log, "Show all N lines";
  for a host command, stdout and stderr labelled, with the exit code, scrubbed of secrets.
- **S8 Deep link to a tab.** `/plans/<id>#checks` opens Checks.

Rules: R2, R5, R7. The raw change is read from the stored plan, not a summary.
Grounding: `docs/help/plan-page.md`, `docs/help/approve-a-plan.md`, ADR-0130; e2e `snapshots.spec.ts`,
`quickstart.spec.ts`.

## UC-D02 Approve a destructive plan

Actors: Owner
Goal: "I know what I'll lose; do it."
Scenes:

- **S1 Acknowledge, approve, run (main).** The plan shows its amber band, "What will be lost" and
  the raw change above the tabs. Owner ticks "Acknowledge the loss", "Approve", then "Run now" on
  the band. "Approve and run" is never offered.
- **S2 Not acknowledged (failure).** Approve stays disabled until the loss is acknowledged.
- **S3 Only on the plan page.** In chat, the Inbox, a run page or a runbook step, the plan shows a
  link to its page and no approve control.
- **S4 Second-person rule.** See UC-A03 S5.

Grounding: `docs/help/approve-a-destructive-plan.md`; e2e `snapshots.spec.ts`.

## UC-D03 Find a plan

Actors: Owner
Goal: "What is waiting on me, what ran, what didn't?"
Scenes:

- **S1 Needs you (main).** `/plans` opens on "Needs you": waiting for approval and approved-not-run,
  with a count. Rows: state, title, first fact, proposer, time (hover for the exact moment).
- **S2 Other tabs.** Running, Finished, Not run (rejected, expired, invalid), All. With nothing
  waiting the page opens on All.
- **S3 Filter by VM.** Enter a VMID, "Filter"; only that VM's plans.
- **S4 Link to a tab.** `/plans?status=finished` opens Finished; `?status=pending` opens Needs you.

Grounding: `docs/help/plans.md`.

## UC-D04 Change a VM's power state

Actors: Owner; Hypervisor
Goal: "Start, shut down or reboot this VM safely."
Scenes:

- **S1 Shut down a running VM (main).** VM 9001 Actions > "Shut down" makes a plan; Approve and run;
  the VM shows stopped.
- **S2 Start a stopped VM.** 9004 Actions > "Start"; Approve and run; it shows running.
- **S3 Reboot.** 9001 Actions > "Reboot"; the run completes; uptime resets.
- **S4 Only fitting actions.** A running VM offers no "Start"; a stopped one offers no "Shut down"
  or "Reboot".
- **S5 Outside change between plan and apply (failure).** As UC-D01 S4.

Grounding: `docs/help/start-shut-down-or-reboot-a-vm.md`; e2e `quickstart.spec.ts`.

## UC-D05 Take, roll back and delete snapshots

Actors: Owner; Hypervisor
Goal: "Save a point I can go back to; go back; tidy up."
Scenes:

- **S1 Take (main).** Snapshots tab, "New snapshot": Name, optional Description, "Include memory",
  "Take snapshot"; a plan; Approve and run; the snapshot lists.
- **S2 Bad name (failure).** A name with capitals or a leading digit is refused before a plan.
- **S3 Roll back.** "Roll back" on a snapshot: a destructive plan (UC-D02); after apply the VM is at
  that snapshot.
- **S4 Delete.** "Delete": a destructive plan; after apply it is gone.
- **S5 Safety snapshots.** The "Safety snapshots" card lists snapshots taken before risky changes;
  "Plan clean-up" proposes deleting old ones (destructive).

Grounding: `docs/help/take-a-snapshot.md`; e2e `snapshots.spec.ts`.

## UC-D06 Back up a VM now

Actors: Owner; Hypervisor
Scenes:

- **S1 Back up now (main).** Actions > "Back up now" (or on the Backups tab): a plan to a backup
  storage; Approve and run; the running step shows a real percentage bar; the new backup lists
  newest first.
- **S2 Skipped disk.** A VM with a disk in "Skipped disks" (UC-J06): the plan says the disk is left
  out and why.

Grounding: `docs/help/vm-page.md`, `docs/backups.md`; e2e `backups.spec.ts`.

## UC-D07 Restart or stop a container

Actors: Owner or Scoped operator; Runtime relay
Scenes:

- **S1 Restart (main).** On the stack Overview, open `shop-web-1`, "Restart": a plan; Approve and
  run; restarts count goes up.
- **S2 Stop.** "Stop": a plan; after apply the container shows stopped.
- **S3 Host unreachable (failure).** The relay is unreachable; the plan fails with the reason; the
  stack page shows the host as not answering.
- **S4 One-container stack.** The stack head's Actions holds "Restart" and "Stop".

Grounding: `docs/help/stack-page.md`, `docs/runtime-relay.md`; e2e `runtime.spec.ts`.

## UC-D08 Deploy a stack

Actors: Owner; Deploy runner
Goal: "Roll out what the repository declares."
Scenes:

- **S1 Deploy (main).** Stack head "Deploy": a plan with the compose diff, the runner's preview, the
  exact command and blast radius; Approve and run; the runner's events stream into the step;
  Changes lists the deploy.
- **S2 Deploy fails (failure).** The `proxy` deploy fails after its first event; the outcome names
  the failure; the stack keeps its previous revision.
- **S3 Nothing to deploy.** Declared equals running: the plan says there is no change.

Grounding: `docs/deploy-runners.md`, spec 058; e2e `deploy.spec.ts`.

## UC-D09 Reconcile drift on its own schedule

Actors: Owner; Scheduler
Goal: "When a stack drifts, propose the fix; I'll approve it."
Scenes:

- **S1 Switch on (main).** Owner turns Reconcile on for a stack. The next drift check finds it
  drifted and a deploy plan waits in the Inbox. Nothing applies until approved.
- **S2 Switch off.** No plan is proposed; the drift item still appears.

Grounding: `docs/drift-checks.md`; e2e `drift-checks.spec.ts`.

## UC-D10 Patch a host and reboot it

Actors: Owner; Host (SSH, patch account)
Scenes:

- **S1 Patch (main).** From the Hygiene report or the host's Health, Owner plans a patch; the plan
  shows the fixed script and the packages; Approve and run; the result lists what was updated.
- **S2 Reboot required.** The result says a reboot is required; "Plan a reboot" makes its own plan.
- **S3 No patch user (failure).** Without a patch account the action is not offered and says why.

Grounding: `docs/host-hygiene.md` section 5; e2e `patching.spec.ts`.

## UC-D11 Change proxy routes and DNS records

Actors: Owner; Proxy; DNS server
Scenes:

- **S1 Push routes (main).** The proxy service's Routes tab shows changed, missing and extra
  routes; Owner plans the sync; the plan shows the file diff; after apply the files are read back
  and match.
- **S2 Push DNS records.** The DNS service's DNS records tab: a table to add, change, remove;
  after apply the records read back and match; the unmanaged record is left alone.
- **S3 Read-back mismatch (failure).** The read-back differs; the outcome says so and the
  out-of-sync item stays.

Grounding: `docs/proxy-routes.md`, `docs/dns-records.md`; e2e `network.spec.ts`.

## UC-D12 Renew a certificate

Actors: Owner; Host (SSH); Expiry sources
Scenes:

- **S1 Renew (main).** On the Expiry report, the expiring wiki certificate shows "Renew"; the plan
  shows the exact commands and the host; Approve and run; the certificate is read again and its
  date moves out.
- **S2 No renewal entry.** A certificate without an entry has no Renew button.

Grounding: `docs/cert-renewal.md`; e2e `cert-renewal.spec.ts`.

## UC-D13 See a check run in a sandbox

Actors: Owner; Sandbox
Scenes:

- **S1 Passed (main).** A stack, IaC or proxy plan carries "Checked in a sandbox: passed" with the
  recipe and exit code; "Output" opens the redacted excerpt (at most 4 KiB).
- **S2 Failed.** "failed", with the output; the plan can still be approved; the owner decides.
- **S3 Not checked.** No sandbox could open: "Not checked in a sandbox"; the plan is not failed.
- **S4 Output blocked by the guard.** The guard's reasons show instead of the output.

Real-host runs of each sandbox adapter belong to the live test plan (tests 54 to 64).
Grounding: `docs/help/sandbox-checks.md`.

## UC-D14 Apply with a short-lived credential

Actors: Credential broker; Hypervisor; Forge
Scenes:

- **S1 Minted and revoked (main).** With the broker on, an apply uses a credential minted for that
  change; History shows it minted and revoked; no standing token is used.
- **S2 Mint fails (failure).** The broker cannot mint; the apply fails and says why; it never falls
  back to the static token.

Grounding: `docs/credentials.md`; e2e `credentials.spec.ts`.
