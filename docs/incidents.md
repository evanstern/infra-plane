# Incidents and postmortem drafts

An incident is one place for a failure you are working: the alert groups and checks that belong to
it, your notes, the plans you open, what you did, and afterwards a postmortem you can keep. The
design is `specs/066-incidents/` and `docs/adr/0045-incidents-and-postmortems.md`.

Only an operator declares, acknowledges, notes, resolves or reopens an incident. infra-plane
suggests one and may add a new alert group to an open incident; it never creates or closes one.

## Life of an incident

1. **Suggest.** An `alert.group` Inbox item whose critical alert has been open longer than
   `IP_INCIDENT_SUGGEST_AFTER_MINUTES` (default 15) offers **Declare incident**.
2. **Declare.** `incident_declare` takes a title, a severity and the Inbox item or alert group it
   comes from (and optional entities). The source's entities become the incident's, and the source
   becomes its first member. Its undo removes the incident while it has no notes and no plans.
3. **Work.** Acknowledge it (with an optional note), add notes, add or remove members, and link
   plans. While it is open or acknowledged, a new alert group on one of its entities joins it
   automatically, and the audit says so. Member groups stop showing their own Inbox item; the
   `incident.open` item (Cannot wait) carries them.
4. **Resolve.** A resolution text is required. Resolving starts the postmortem draft in the
   background. Reopening keeps the draft.
5. **File.** Review the draft, edit any section, and file it. Filing writes it to the knowledge
   store as `urn:infra-plane:postmortem:<incident id>`. Replacing a filed one needs a confirmation.
   Unfile deletes the record from the store.

## Operations

| Operation                                                     | Who      | Undo                                |
| ------------------------------------------------------------- | -------- | ----------------------------------- |
| `list_incidents` (status, entity, window), `get_incident`     | agents   | none (reads)                        |
| `incident_declare`                                            | operator | `incident_delete`                   |
| `incident_acknowledge`, `incident_reopen`, `incident_resolve` | operator | the matching state change back      |
| `incident_note_add`                                           | operator | `incident_note_remove`              |
| `incident_members_set`, `incident_plan_link` (with `unlink`)  | operator | the same call with the sets swapped |
| `postmortem_edit`                                             | operator | the previous section text           |
| `postmortem_file`                                             | operator | `postmortem_unfile`                 |

Through the assistant each write asks first, like every record write.

## API

All under `/api/incidents`, operator session and CSRF: `POST /` declare; `GET /:id`;
`POST /:id/acknowledge|notes|members|plans|resolve|reopen`; `DELETE /:id`;
`GET|PUT /:id/postmortem`; `POST|DELETE /:id/postmortem/file`. There is no list route. A stale
`expectedVersion` is `409 incident.conflict`.

## The postmortem draft

The draft has seven sections: summary, impact, timeline, cause, what went well, what to change and
follow-ups. The model is given the incident's events, alerts, notes and audit entries as numbered
sources and must cite them (`[S3]`). Each sentence is checked with the same citation check as an
answer; a sentence that is the model's own conclusion is marked `[inferred]`. If no model is
configured, or it fails or answers unreadably, the draft is a template filled from the same
records and the view says which. The demo model drafts a deterministic text.

## Filing

The target is `IP_INCIDENT_KNOWLEDGE_STORE`, else the store `IP_KNOWLEDGE_STORE` configures. With
neither, the draft stays in infra-plane, is still editable, and filing says why it is not
available. See `docs/deploy.md` for the settings and `docs/knowledge-capture.md` for the store.

## Timeline

Incident events (declared, acknowledged, note, resolved, reopened, postmortem filed) appear on the
Timeline with kind `incident`; events of member alert groups are grouped under the incident with a
link to it. Filtering the Timeline by kind `incident` lists every incident.

## In the app

- **Declare incident** is on every Inbox item's evidence view, and is the secondary action of an
  alert group once the suggestion applies. It opens a dialog that names what will be grouped; nothing
  is written until you press Declare.
- `/incidents/:id` shows the pill, severity, entities, evidence, members, the incident's events as
  one Timeline group, notes, plans, the resolution and the postmortem draft. There is no list page;
  the Timeline filtered by kind `incident` lists them.
- **Open a reboot plan** on the page creates the plan, links it to the incident and lands on the
  plan, which links back. Nothing runs until the plan is approved on its own page.
- The postmortem editor shows the seven sections, the sources and an `[inferred]` count. File
  shows the store and URN first; replacing a filed postmortem asks again.
- The demo stack offers the suggestion after one minute and files to a fake store
  (`deploy/compose.demo.yaml`).
