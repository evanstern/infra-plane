# Research: Unified change timeline

## R1. Read in place, or store events

- **Decision:** read each source in place and merge at query time. No `timeline-event` record
  type.
- **Rationale:** ADR-0011 forbids a record living in two sources of truth; ADR-0007 queries
  sources in place. The audit log already holds every change with actor and target.
- **Alternatives:** an event store written by each slice (rejected: a second copy of audit
  entries, and every writer must remember to write twice); a projection rebuilt from audit
  (rejected for now: no measured need, and it adds a staleness problem).

## R2. Which sources ship first (the card's open question)

- **Decision:** the kinds that exist (SPEC §9.1): audit-derived plan, apply, restore-proof and
  agent-key events, and backup runs from the backup service.
- **Rationale:** commits, deploys, container restarts, alerts and board changes have no source in
  the product yet. Each later slice adds a source; TASK-45 adds container actions (which will be
  audit entries, so a mapping, not a source).
- **Alternatives:** reading the hypervisor's own task list (rejected: tasks the product started
  already appear as `change.applied`; tasks started outside it are drift, TASK-48's concern).

## R3. Tool → kind mapping (audit source)

Only `outcome: succeeded` entries map, except `apply_change.outcome`, whose outcome becomes the
event's outcome.

| Audit tool              | Outcome                  | Kind                     | Entity          |
| ----------------------- | ------------------------ | ------------------------ | --------------- |
| `plan_change`           | succeeded                | `plan.proposed`          | `vm:<vmid>`     |
| `approve`               | succeeded                | `plan.approved`          | target's vmid   |
| `reject`                | succeeded                | `plan.rejected`          | target's vmid   |
| `apply_change.outcome`  | succeeded/failed/unknown | `change.applied`         | target's vmid   |
| `backups.record_proof`  | succeeded                | `restore-proof.recorded` | target's key    |
| `agent_key.create`      | succeeded                | `agent-key.created`      | none            |
| `agent_key.revoke`      | succeeded                | `agent-key.revoked`      | none            |

The implementer MUST confirm each tool name against the code (UI and MCP surfaces) and record any
difference in `deviations.md`; the kinds above do not change. Reads, sign-in/out, `*.intent`,
`gate.recover`, refusals and failures of the call itself never map.

## R4. Filtering audit by tool efficiently

- **Decision:** extend `QueryFilter.where` so a value may be a readonly array meaning "any of";
  the postgres store compiles it to `IN`, the memory store to `includes`. The contract suite
  gains cases.
- **Rationale:** the audit log is dominated by reads (`inventory.read` on every page load).
  Post-filtering would scan many pages to fill one.
- **Alternatives:** one query per tool and a merge (rejected: seven queries per page).

## R5. Paging across sources

- **Decision:** order by `(at desc, id desc)`. The cursor is the last returned event's
  `(at, id)`, base64url JSON. Each source returns events strictly before the cursor, up to
  `limit`; the service merges and takes `limit`. Sources apply the time window themselves.
- **Rationale:** stateless, and every event has a stable id derived from its record
  (`urn:infra-plane:audit:<uuid>` → event id `audit:<uuid>`; backup → `backup:<source>:<id>`).
- **Edge:** the audit store's own cursor is by `createdAt`; the source converts the timeline
  cursor to a `to` bound plus an id tiebreak it applies itself.

## R6. Web phases and TASK-97

- **Decision:** the `/timeline` page can be built on today's shell; when TASK-97 merges first,
  the page adopts its frame and the top-bar link is added to its link list if TASK-97 left
  Timeline out. The Changes tab is built only on TASK-97's entity frame. If TASK-97 has not
  merged when phases 1–4 are done, the lane waits rather than building a throwaway tab.
- **Rationale:** runbook lane C ordering; lane A owns the shell files.

## R7. Filters set by the assistant

- **Decision (Spec):** the "Clear" control shows whenever any filter is set, not only when the
  assistant set one. It is a superset of SPEC §9.1, and needs no "who set it" state before UI
  intents exist (TASK-94).

## R8. "via assistant"

- **Decision:** the event's `via` comes from an optional `via` field on the audit entry. No entry
  carries it until TASK-91; the contract, mapping and row display are built and tested with a
  fixture now.
