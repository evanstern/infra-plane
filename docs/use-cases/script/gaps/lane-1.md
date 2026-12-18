# Gaps: lane 1 (areas A, B and H)

Where the code does not do what a use case says, or the demo cannot show it. Each gap is marked
`GAP-L1-<n>` beside the step in the script. Paths are relative to the repository root. The use case
files were not changed.

| Id        | Test           | Kind                                       |
| --------- | -------------- | ------------------------------------------ |
| GAP-L1-1  | A01-S1         | Behaviour differs                          |
| GAP-L1-2  | A01-S2, A02-S2 | Behaviour differs                          |
| GAP-L1-3  | A01-S3         | Label differs                              |
| GAP-L1-4  | A02-S1         | Behaviour differs                          |
| GAP-L1-5  | A03-S2         | Feature absent                             |
| GAP-L1-6  | A03-S4         | Label not found                            |
| GAP-L1-7  | A03-S5         | Label differs, demo cannot show one branch |
| GAP-L1-8  | A04-S1         | Label differs                              |
| GAP-L1-9  | A05-S3         | Feature absent                             |
| GAP-L1-10 | B01-S4         | Feature absent                             |
| GAP-L1-11 | B04-S6         | Demo cannot show it                        |
| GAP-L1-12 | B05-S2         | Behaviour differs                          |
| GAP-L1-13 | B06-S2         | Behaviour differs                          |
| GAP-L1-14 | B07-S13        | Demo cannot show it                        |
| GAP-L1-15 | B07-S14        | Demo cannot show it                        |
| GAP-L1-16 | B07-S15        | Demo cannot show it                        |
| GAP-L1-17 | B07-S17        | Demo cannot show it                        |
| GAP-L1-18 | H01-S6         | Feature absent                             |
| GAP-L1-19 | H02-S1         | Not confirmed                              |
| GAP-L1-20 | H04-S1         | Label differs                              |
| GAP-L1-21 | H04-S2         | Behaviour differs                          |

### GAP-L1-1 Signed-out page does not answer 401

- **Test:** A01-S1, step 1
- **Use case says:** Visitor opens `/`. The page answers 401 and shows the Sign in card.
- **Code does:** The root route renders the Sign in card when `operator` is null and sets no status. The 401 exists only on API calls (`/api/...`), which a route loader turns into the card. No code sets a 401 on the page document.
- **Evidence:** `apps/web/app/root.tsx:35` (operator null), `apps/web/app/root.tsx:68-72` (card, no status); `apps/web/app/lib/api.ts:468` (401 becomes the signed-out marker). The walk should read the real status in dev tools to confirm.

### GAP-L1-2 Deep link and expired session do not return to the page

- **Test:** A01-S2 step 3; A02-S2 step 3
- **Use case says:** After sign-in the person lands on the exact page and tab they asked for.
- **Code does:** The Sign in button links to `/auth/sign-in` with no `returnTo`, and the sign-in route falls back to `/`, which goes to the Inbox. Only a hand-built address with `?returnTo=` lands on the deep page (the e2e specs do this).
- **Evidence:** `apps/web/app/components/sign-in-card.tsx:22`; `apps/api/src/auth/routes.ts:54` (`safeReturnTo(c.req.query("returnTo"))`, default `/`).

### GAP-L1-3 No-binding page says "Sign-in refused"

- **Test:** A01-S3, steps 2 and 3
- **Use case says:** A page that says they have no access.
- **Code does:** A plain HTML page, status 403, heading "Sign-in refused", text "Your account is not an infra-plane operator." with a link "Back to infra-plane". No "no access" wording and no use of the app's shell.
- **Evidence:** `apps/api/src/auth/routes.ts:25-27` (page template), `apps/api/src/auth/routes.ts:112-116` (refusal). The demo person `outsider@example.internal` is in `packages/identity-fake/src/issuer.ts:46`; the script README's table of people omits it.

### GAP-L1-4 Sign out does not land on the Sign in card

- **Test:** A02-S1, step 3
- **Use case says:** After "Sign out" the person lands on the Sign in card.
- **Code does:** The sign-out route redirects (303) to the identity provider's end-session address, else `/`. With the demo issuer that page is the plain text "signed out". Real providers decide their own landing.
- **Evidence:** `apps/api/src/auth/routes.ts:132-155` (target), `packages/identity-fake/src/issuer.ts:318` (text "signed out"); `e2e/shell.spec.ts` asserts `getByText("signed out")`.

### GAP-L1-5 Viewer is not shown a read-only page

- **Test:** A03-S2, steps 2, 3 and 6
- **Use case says:** Actions menu and plan buttons are absent or disabled with a reason for a viewer; a plan shows no Approve.
- **Code does:** The snapshots tab's `canChange` is `!stale && !vm.lock`, with no role in it. The "Take snapshot" form shows to the viewer and the refusal comes back after the click as an alert (the e2e spec relies on this). No role check was found for the plan page's Approve buttons either.
- **Evidence:** `apps/web/app/components/vm-snapshots.tsx:62`, `:226`; `e2e/authorization.spec.ts` (SC2: "A change is refused, in words"). Only the Settings page reads the role (`apps/web/app/routes/settings.tsx:158-176`, `apps/web/app/components/shell/user-menu.tsx:24-34`).

### GAP-L1-6 Refusal page for an out-of-scope stack: label not found

- **Test:** A03-S4, step 1
- **Use case says:** The page refuses, naming no details.
- **Code does:** The API answers 403 for what is out of scope (`/api/vms/9003`), but no dedicated "not allowed" page or text was found for the stack route. A 403 that the loader does not handle reaches the root error boundary, which prints "Something went wrong" and the status text (label not found for any refusal wording).
- **Evidence:** `apps/web/app/lib/api.ts:463-470` (only 401 is handled), `apps/web/app/root.tsx:100-118` (error boundary); `e2e/authorization.spec.ts` SC3 checks the API status only. The walk should record what the page really shows.

### GAP-L1-7 Self-approval wording differs; the refusal branch cannot run on the demo

- **Test:** A03-S5, steps 3 and 4
- **Use case says:** The plan says "self-approved: no other approver"; with another eligible approver the proposer's Approve is refused with the reason.
- **Code does:** Before approval the page says "You are the only approver for this plan; your approval is recorded as a self-approval."; after, "Approved by the person who proposed it, as a self-approval: no other approver existed." The demo's owner is one person bound by subject, so no second eligible approver exists and the refusal branch cannot be reached without editing the bindings file.
- **Evidence:** `apps/web/app/routes/plans.$id.tsx:275-283`; `deploy/compose.demo.yaml:121-123` (comment on the single owner subject), `deploy/compose.demo.yaml:196`.

### GAP-L1-8 User menu has an entry the use case does not list

- **Test:** A04-S1, step 4
- **Use case says:** The user menu holds Secrets, Audit, Settings, Sign out.
- **Code does:** The menu holds "Audit", "Secrets", "Household status", "Settings", then "Sign out" (a "Policy" entry exists but is switched off).
- **Evidence:** `apps/web/app/lib/user-menu.ts:12-19`; `e2e/shell.spec.ts` ("user menu" test lists the same five).

### GAP-L1-9 The command bar has no "check" run

- **Test:** A05-S3, step 2
- **Use case says:** Typing `check demo-web` offers a "Run" and Enter opens the VM page with the run ready.
- **Code does:** "Run" offers only Start, Shut down, Reboot, "Back up now" and "Take a snapshot" for a VM, and only when the bar is opened on that entity's page (the scope). No command named "check" exists, and "Run" is empty away from an entity page.
- **Evidence:** `apps/web/app/lib/commands.ts:66-70`, `:104-135`; `apps/web/app/lib/command-search.ts:142`, `:158-166`; `e2e/command-bar.spec.ts` uses `reboot`. The "Check this VM" run belongs to Automation (`e2e/agents.spec.ts:22`), not to the bar.

### GAP-L1-10 No Inbox item for a stopped VM

- **Test:** B01-S4, step 1
- **Use case says:** When a VM stops out of band, a new item appears in the right group.
- **Code does:** No Inbox kind watches VM power state. A stopped VM can raise an item only through a check that goes down on it, and that is not shown by any spec. The list is read on load and after an action; no timer was found in the Inbox route.
- **Evidence:** `packages/core/src/app/inbox/kinds/` (38 kinds, none for VM state); `apps/web/app/routes/inbox.tsx:62-117` (no polling). The test records what really appears.

### GAP-L1-11 The demo cannot show a guard-flagged plan

- **Test:** B04-S6
- **Use case says:** A plan from a tainted turn shows "Open to review" and no approve buttons.
- **Code does:** The plan block does this (`taint` gives the blocked reason and the "Open to review" link), but the demo compose file sets no `IP_GUARD`, so no turn is ever tainted. No spec covers the Inbox case.
- **Evidence:** `packages/ui/src/components/ds/plan-block.tsx:255-275`; `deploy/compose.demo.yaml` (no `IP_GUARD`); `docs/help/guard.md` ("off until your deployment turns it on").

### GAP-L1-12 "Investigate" is disabled, not a way into Settings

- **Test:** B05-S2, step 1
- **Use case says:** With no agent runtime the button leads to "Add one in Settings".
- **Code does:** The "Investigate" button is disabled. Under it a text "No investigator runtime is configured." holds a separate link "Add one in Settings". The stock demo always has runtimes, so the test needs a changed compose file.
- **Evidence:** `apps/web/app/components/inbox/investigate-action.tsx:41-65`.

### GAP-L1-13 "Declare incident" on a suggestion is the second action

- **Test:** B06-S2, step 2
- **Use case says:** The suggested alert group shows "Declare incident" as its first action.
- **Code does:** The alert group's primary action is "Open the Health tab" or "Open the alerts"; "Declare incident" is its `secondary`, drawn as the outlined second button.
- **Evidence:** `packages/core/src/app/inbox/kinds/alert-group.ts:108-118`; `apps/web/app/components/inbox/evidence-view.tsx:128-140`; `e2e/incidents.spec.ts` reads `item.secondary.label`.

### GAP-L1-14 The demo cannot leave a drill behind

- **Test:** B07-S13
- **Use case says:** A drill that leaves something behind files an Inbox item under "Cannot wait".
- **Code does:** The kind exists ("A drill VM was left behind: ...") but no control port of the drill fakes leaves a target behind, and no e2e spec reaches it.
- **Evidence:** `packages/core/src/app/inbox/kinds/drill-leftover.ts:18-33`; `packages/drill-fake/src`, `packages/drill-archive-fake/src` (no leftover hook); `e2e/drills.spec.ts` (no leftover step).

### GAP-L1-15 The demo has no sandbox

- **Test:** B07-S14
- **Use case says:** A sandbox that could not be closed files an item.
- **Code does:** The kind exists, but the demo sets no `IP_SANDBOX`, so no sandbox runs and none can be left open.
- **Evidence:** `packages/core/src/app/inbox/kinds/sandbox-leftover.ts:17-28`; `deploy/compose.demo.yaml` (no `IP_SANDBOX`); `apps/server/src/config.ts:786`.

### GAP-L1-16 The demo has no delegation

- **Test:** B07-S15
- **Use case says:** An item asks the operator to sign in again for delegated agent calls.
- **Code does:** The kind exists, but the demo sets no delegation adapter, so no call is refused with `delegation.unavailable`.
- **Evidence:** `packages/core/src/app/inbox/kinds/delegation-sign-in-needed.ts:52-62`; `deploy/compose.demo.yaml` (no delegation setting); `docs/help/delegation.md`.

### GAP-L1-17 The demo has the weekly retrospective off

- **Test:** B07-S17
- **Use case says:** A weekly retrospective item (and a "stopped" item) shows.
- **Code does:** With `IP_RETRO_MINERS` unset the "Run now" button answers "The retrospective is off; enable a miner with IP_RETRO_MINERS." The demo compose file sets none.
- **Evidence:** `apps/web/app/components/settings/retrospective-section.tsx:80-84`; `packages/core/src/app/retrospective/config.ts:75`; `deploy/compose.demo.yaml` (no retrospective setting).

### GAP-L1-18 The incident page does not hide its buttons from a viewer

- **Test:** H01-S6, step 2
- **Use case says:** A viewer sees the incident and no buttons.
- **Code does:** "Acknowledge", "Resolve", "Add note" and "Link plan" show whenever the incident's state allows them. No role is read on the page, so a viewer sees the buttons and the server refuses the write.
- **Evidence:** `apps/web/app/components/incidents/incident-view.tsx:122` (`active` is the incident state only), `:294-309`, `:506-519`, `:440-480`.

### GAP-L1-19 Postmortem cited by the assistant: not confirmed

- **Test:** H02-S1, step 9
- **Use case says:** The filed postmortem is stored as knowledge and the assistant can cite it.
- **Code does:** The page files it and shows the URN. Nothing read shows that the demo's fake knowledge store (`IP_INCIDENT_KNOWLEDGE_STORE=fake`, "lives with the process") is also a source the assistant searches, and no spec asks a question about it. Label and behaviour not found.
- **Evidence:** `deploy/compose.demo.yaml:159-161`; `apps/web/app/components/incidents/postmortem-editor.tsx:93-96`; `e2e/incidents.spec.ts` stops at the filed URN.

### GAP-L1-20 Audit filter button is "Filter", not "Apply"

- **Test:** H04-S1, step 3
- **Use case says:** Filters, then "Apply".
- **Code does:** The Audit form's submit button reads "Filter". ("Apply" is the Timeline's button.)
- **Evidence:** `apps/web/app/routes/audit.tsx:281-283`; `e2e/audit-export.spec.ts` clicks "Filter".

### GAP-L1-21 The audit page does not show the chain state on load

- **Test:** H04-S2, step 1
- **Use case says:** The page shows the hash chain verifies.
- **Code does:** The banner ("Chain intact" or "Broken at entry #N: <reason>") shows only after "Verify integrity" is pressed. On load there is no statement.
- **Evidence:** `apps/web/app/routes/audit.tsx:124-130`, `:179-188`, `:205`; `packages/ui/src/components/ds/audit-row.tsx:74-91`.
