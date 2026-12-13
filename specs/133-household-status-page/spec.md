# Feature Specification: Household status page

**Feature branch:** `task-84-local` · **Card:** TASK-84 · **Spec:** 133 · **ADR:** 0126
**Status:** Draft. Builds on the Check family (spec 045, TASK-66), incidents (spec 066, TASK-70),
the service catalog (spec 046) and authorization (spec 113, ADR-0100). Operator cards W5-OC-1 are
open; the decisions below are the recommendations, and the orchestrator records the answers.

## Context

People who are not operators need to see whether the services they use are working, and why
something is slow. The product design (SPEC section 12, question Q8) puts this at its own address
in a minimal shell with no top bar. It must not show anything an operator would not want a
guest to read.

## Design decisions

- **D1. Sign-in and role.** The same OIDC sign-in. ADR-0100 gains a role `household` that may
  read the status page and nothing else. Its binding scope is `all` (it covers one fixed
  resource, `household-status`). An agent key cannot hold it. A person admitted only by a
  `household` binding is admitted at sign-in. Under `IP_AUTHZ=legacy` there are no household
  members. The operator shell sends a household-only person to `/status`.
- **D2. Four words.** Working, Slow, Not working, Unknown, from the Check family's rollup:
  `up` Working, `flapping` Slow, `down` Not working, `silent` or no checks Unknown.
- **D3. Reasons.** A reason comes only from an active status note on the service (up to 280
  characters, optional expiry) or the title of an open incident whose entities include the
  service or its placement. A note wins over an incident. Never a host, address, VM id, check name
  or error text.
- **D4. Which services.** The catalog entry gains `household: { show, name?, description? }`.
  Only `show: true` entries appear, named by `name`, else the display name, else the service name.
- **D5. Status notes.** One record per service (`status-note`). `set_status_note` and
  `clear_status_note` are operator-only `record` operations; `PUT` and `DELETE
  /api/services/:name/status-note` and the service page do the same. Each is audited as a change.
  An expired note stays on the record (the operator can see and renew it) and is not shown.
- **D6. The view.** `GET /api/household/status` returns `{ services: [{ id, name, description,
  state, reason, since }], readAt }`. The schema is strict: it has no field for anything internal.
  The household role, or anyone with a binding, may read it. Every other API read by a
  household-only person is refused (`authz.denied`), lists included.
- **D7. The page.** `/status`, in a minimal shell: app name, "Signed in as ...", sign out. Large
  rows with the state as icon and word (never colour alone), the reason line, "since ..." for a
  state that is not Working, and "Updated <time>". It refreshes every minute. Mobile first.
- **D8. Operators.** The service page gains a Status note control (set, replace, clear, expiry),
  the service form gains the household block, and the user menu gains "Household status".
- **D9. Demo.** Three demo services are marked, one has a note, and `household@example.internal`
  (subject `fake-household`) is bound to `household` in the demo bindings.
- **D10. Exposure.** Nothing in this task binds a real person. W5-OC-2 (real exposure) is the
  operator's go-ahead.

## Success criteria

- **SC1** Each of the four states is produced from the right Check state, and a service with no
  checks reads Unknown.
- **SC2** A view built over checks, errors and incidents that hold hostnames, addresses and error
  text contains none of them.
- **SC3** An active note shows as the reason; an expired note does not; an open incident naming
  the service shows its title when there is no note; a resolved incident does not.
- **SC4** A household person reads the status page and is refused the estate, Inbox, Settings,
  chat and plans; may not set a note; cannot be bound as an agent key.
- **SC5** An operator sets and clears a note through the API and through the operations; each is
  audited as a change; a non-operator is refused.
- **SC6** The web page shows the four words with icons, the reason and the update time; a
  household-only person landing on an operator page is sent to `/status`.
- **SC7** e2e: `household@example.internal` signs in, lands on `/status`, sees the demo services
  with plain states and the note, and is sent back from `/estate`.
- **SC8** `docs/household-status.md` and `docs/authorization.md` document the role, how to add a
  person, how to mark a service, notes, and what is never shown.
