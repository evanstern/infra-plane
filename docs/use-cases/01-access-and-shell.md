# A. Access and shell

Getting in, being shown only what your role allows, and moving around the app.

## UC-A01 Sign in

Actors: Signed-out visitor (becomes Owner, Operator, Viewer or Household member); Identity provider
Goal: "Let me in, and take me where I was going."
Trigger: A person opens any address of the app without a session.
Before: The person has a binding (or is named in the operator settings).

Scenes:

- **S1 Sign in from the front door (main).**
  1. Visitor opens `/`. The page answers 401 and shows the Sign in card, and nothing about the estate.
  2. Visitor chooses "Sign in". The identity provider asks who they are (the demo issuer signs in
     at once).
  3. The app lands on the Inbox. The top bar shows who is signed in.
- **S2 Deep link survives sign-in.**
  1. Visitor opens a deep address, such as `/estate/vms/9001/backups`.
  2. Signs in.
  3. Lands on that exact page and tab, not on the Inbox.
- **S3 No binding (failure).**
  1. A person the identity provider knows, but who has no binding, signs in.
  2. The app refuses them with a page that says they have no access; nothing of the estate shows.
- **S4 Household member lands on the status page.**
  1. A household member signs in.
  2. They land on `/status`, never the Inbox (see UC-L01).

After: A session cookie; an audit row for the sign-in.
Rules: R1, R8. A signed-out page leaks nothing (no names, counts or ids).
Grounding: `docs/identity/`, ADR-0013, TASK-29; e2e `signed-out.spec.ts`, `shell.spec.ts`.

## UC-A02 Sign out

Actors: Any signed-in person
Goal: "End my session on this browser."
Scenes:

- **S1 Sign out (main).** Person opens the user menu, chooses "Sign out", lands on the Sign in
  card. Back button does not reveal estate pages.
- **S2 Session expired.** The session lapses while a page is open; the next action shows the Sign
  in card and, after signing in, returns to the page.

Grounding: e2e `signed-out.spec.ts`.

## UC-A03 See only what my role allows

Actors: Owner, Scoped operator, Viewer, Household member
Goal: "Show me my part of the estate, and only let me do what I may."
Before: Cedar authorization on (`IP_AUTHZ=cedar`), the demo bindings.

Scenes:

- **S1 Owner sees everything (main).** Estate tree lists both nodes, all VMs, all stacks and
  services; Settings shows all five tabs.
- **S2 Viewer reads, cannot act.** Viewer opens a VM page: the Actions menu and plan buttons are
  absent or disabled with a reason; Settings shows Appearance and "owners manage the rest".
  Opening a plan shows no Approve.
- **S3 Scoped operator sees their scope only.** The media operator sees the `shop` stack and what
  it runs on, can restart a `shop` container through a plan, and does not see other stacks in the
  tree, Inbox, Timeline or search.
- **S4 Scoped operator refused out of scope (failure).** The media operator opens
  `/estate/stacks/docker-example-01/proxy` by address: the page refuses, naming no details.
- **S5 Second-person rule.** An operator proposes a destructive plan while another eligible
  approver exists: their own Approve is refused with the reason. With nobody else eligible, they
  may approve, and the plan says "self-approved: no other approver".

Rules: R8. Lists are filtered, not just buttons hidden.
Grounding: `docs/authorization.md`, ADR-0100; e2e `authorization.spec.ts`.

## UC-A04 Find my way around the shell

Actors: Owner
Goal: "Get to any page in one or two moves."
Scenes:

- **S1 Top bar and Estate tree (main).** The top bar holds the main pages (Inbox, Estate, Plans,
  Automation, Timeline), the Assistant button and the user menu (Secrets, Audit, Settings,
  Sign out). The Estate tree stays open while moving between estate pages and marks the current
  one.
- **S2 Narrow screen.** At phone width the tree folds into a menu, entity tabs become one
  "Section" menu, and list/detail pages show one at a time with "Back to the list".
- **S3 Theme.** Owner switches Light, Dark, System in Settings > General > Appearance; the app
  changes at once and keeps it after reload.
- **S4 Old addresses.** `/vms/9001`, `/backups` and `/backups/<key>` redirect (301) to their new
  homes, keeping the query string.

Grounding: `docs/help/overview.md`, `docs/help/settings.md`; e2e `shell.spec.ts`.

## UC-A05 Go, run or ask from the command bar

Actors: Owner; Assistant
Goal: "Jump to a thing, start a run or ask, without the mouse."
Trigger: Ctrl or Cmd+K on any page.

Scenes:

- **S1 Go to an entity (main).** Owner types `demo-db`; "Go to" lists the VM; Enter opens its page.
- **S2 Open a report.** Owner types `backups`; "Reports" lists the Backups report; Enter opens it.
- **S3 Run.** Owner types `check demo-web`; "Run" offers it; Enter opens the VM page with the run
  ready to start. Nothing has started.
- **S4 Ask.** Owner types a question; "Ask" hands it to the assistant panel, which answers.
- **S5 Keyboard only.** Up and down move, Enter chooses, Esc closes and returns focus.

Rules: The command bar never changes anything itself (R2).
Grounding: `docs/help/command-bar.md`; e2e `command-bar.spec.ts`.

## UC-A06 Look up how to do something

Actors: Owner; Assistant
Goal: "How do I ...?"
Scenes:

- **S1 Ask how (main).** Owner asks "how do I take a snapshot?"; the answer cites the help note
  "App docs" with the release version and names the page and tab where it is done.
- **S2 Design gallery.** Owner opens `/design` to see the design-system components and their
  states (used when reviewing UI changes).

Grounding: `docs/help/`, `docs/wikis.md`; e2e `wikis.spec.ts`, `gallery.spec.ts`.
