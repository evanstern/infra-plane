# The household status page

People who live with the lab and are not its operators can open one page and see whether the
services they use are working, and why one is slow. It is at `/status`, in a minimal screen with
no top bar, no estate tree and no assistant: the app name, "Signed in as ...", Sign out, and one
large row per service. The decision is [ADR-0126](adr/0126-household-status-page.md); the design is
`specs/133-household-status-page/`.

Everything below uses placeholders. Replace them in deployment configuration, never in this
repository.

## What a household member sees

For each service the operator marked, one row with:

- the name and, if the operator wrote one, a short description;
- one of four words with an icon, never colour alone: **Working**, **Slow**, **Not working** or
  **Unknown**;
- a reason line, only when a person wrote one (see below);
- "since ..." for any state that is not Working, when the checks say when it began;
- "Updated ..." at the foot, the time the page was read. The page refreshes itself every minute.

A household member who opens any other address is sent back to `/status`, and every other read
the server answers is refused.

## The four words

The words come from the Check family (the health view, spec 045), which rolls a service's checks
up to the worst state of the checks placed on it, on its stack, host or VM:

| Check state | Household word | Why                                                                 |
| ----------- | -------------- | ------------------------------------------------------------------- |
| `up`        | Working        | Every check passes.                                                 |
| `flapping`  | Slow           | It answers but keeps failing and recovering: working, not reliably. |
| `down`      | Not working    | The checks fail.                                                    |
| `silent`    | Unknown        | The monitor stopped reporting, which does not say it is fine.       |
| no checks   | Unknown        | Nothing is watching it.                                             |

## Reasons

A reason line appears only from one of two places, and a note wins:

1. **A status note.** A short line an operator writes on the service: up to 280 characters on one
   line, with an optional time after which it stops showing. Set it on the service page
   (Estate, the service, Overview, Status note), through `PUT /api/services/:name/status-note`
   (and `DELETE` to clear), or with the `set_status_note` and `clear_status_note` operations in
   the assistant. Only an operator may; each change is audited. An expired note stays on the
   service page so it can be renewed, and is not shown to the household.
2. **An open incident.** The title of the newest unresolved incident whose entities include the
   service (`service:<name>`) or the place it runs (its stack, host or VM). Write incident titles
   for a household reader.

## What is never shown

No host name, IP address, VM id, stack, check name, error text, log line, backup detail, finding
or anything else internal. The page is built field by field from the catalog block, the health
rollup, incident titles, status notes and the clock; the wire schema has no field for anything
else. Free text reaches a household reader only when an operator wrote it as a note or as an
incident title, so do not put an address in either.

## Marking a service

The catalog entry has an optional `household` block. Only a service with `show: true` is listed.

```json
{
  "name": "shop",
  "household": {
    "show": true,
    "name": "The family shop",
    "description": "Where the family orders things online."
  }
}
```

- `show`: true to list the service, false to keep a name and description but hide it.
- `name`: the friendly name, up to 80 characters. Empty falls back to the catalog display name,
  then the service name.
- `description`: one plain sentence, up to 200 characters.

In the app, open the service, Edit facts, and use "Household status page". In the file catalog
(`IP_CATALOG_FILE`) the block is part of the entry object; in the Akashic catalog it is part of
the `infra-plane-service` block. See [`service-catalog.md`](service-catalog.md).

## Adding a household member

1. The person must be able to sign in through the OIDC provider the app already uses.
2. An owner opens Settings, People and access, adds a binding for the person (their subject) or
   a group, with the access level **household** and cover `all`. Or add it to the bindings file
   (`IP_AUTHZ_BINDINGS_FILE`):

   ```json
   [{ "principal": { "kind": "user", "id": "subject-of-a-person" }, "role": "household", "scope": "all" }]
   ```

3. The person signs in and lands on `/status`. A person admitted only by a household binding is
   admitted at sign-in, and need not be in the operator group.

The role needs `IP_AUTHZ=cedar`. With the default `legacy` engine there are no household members,
since legacy knows only operators; operators can still open the page from the account menu
("Household status"). An agent key can never hold the role. Nothing is exposed to anyone until an
owner adds the binding.

## The demo

The demo marks the shop, the proxy and local DNS, puts a note on the shop, and binds
`household@example.internal` (subject `fake-household`) to the household role. Sign in as that
person to see the page.
