# Data model: VM inventory and lifecycle actions

Entities split into two groups:

- **Live state**, read through the hypervisor port and never stored as a source of truth:
  node, VM, snapshot, task.
- **Records**, owned by a record store through the record-store port (ADR-0011): plan,
  approval, audit entry, operator session, agent key, target counter.

Every record has a store-independent id: `urn:infra-plane:<type>:<uuidv7>`.

**Ownership rules (ADR-0011):**

- `plan`, `approval` and `target-counter` change together in the approve and claim
  transactions. They MUST share one owning store; infra-plane refuses to start with a routing
  table that splits them.
- `audit` is written outside those transactions (see Audit ordering), so it can move to
  another store on its own.
- `session` and `agent-key` are security records of infra-plane itself. They are not in
  ADR-0011's list of transferable types and always stay in the built-in store (ADR-0013).

## Live state (hypervisor port)

### Node

| Field | Type | Notes |
|---|---|---|
| `id` | string | Adapter-scoped node id |
| `name` | string | |
| `status` | `online` \| `offline` \| `unknown` | |

### VM

| Field | Type | Notes |
|---|---|---|
| `ref` | `{ node, vmid }` | Adapter-scoped address; `vmid` unique per cluster |
| `name` | string | |
| `status` | `running` \| `stopped` \| `paused` \| `unknown` | |
| `lock` | string \| null | Hypervisor operation lock (for example `snapshot`, `backup`) |
| `cpu` | `{ used: fraction, count }` | |
| `memory` | `{ used, max }` bytes | |
| `disk` | `{ used \| null, max }` bytes | `used` is null when the adapter cannot report it (Proxmox: always, research R2) |
| `uptime` | seconds | 0 when stopped |
| `configDigest` | string \| null | Adapter's config fingerprint, when the hypervisor offers one |
| `observedAt` | timestamp | When this reading was taken |

Containers and templates are excluded in this slice (QEMU VMs only, research R3).

### Snapshot

| Field | Type | Notes |
|---|---|---|
| `name` | string | Unique per VM; validated against the adapter's name rule |
| `takenAt` | timestamp | |
| `description` | string | Stored and shown as data only |
| `includesMemory` | boolean | |
| `parent` | string \| null | |

### Task

| Field | Type | Notes |
|---|---|---|
| `taskRef` | string | Adapter task id (Proxmox: UPID) |
| `status` | `running` \| `ok` \| `failed` | |
| `exitMessage` | string \| null | Hypervisor's message on completion |
| `log` | stream of `{ n, text }` | Read incrementally by line number |

### Inventory snapshot (cache, not a record)

The server keeps the last successful inventory read in memory with its `confirmedAt` time.
It is a cache of live state, so it is never written to a record store. When the hypervisor is
unreachable, the UI shows it marked stale (FR-006) and offers no actions.

## Records (record-store port)

### Plan

| Field | Type | Notes |
|---|---|---|
| `id` | URN | `urn:infra-plane:plan:<uuidv7>` |
| `action` | `vm.start` \| `vm.shutdown` \| `vm.reboot` \| `snapshot.create` \| `snapshot.rollback` | |
| `target` | `{ adapter, node, vmid, name }` | Name kept for display; `vmid` is the key |
| `params` | object | Action arguments (for example snapshot name, description, `includeMemory`) |
| `requestedBy` | actor | `{ kind: operator, subject }` or `{ kind: agent, keyId }` |
| `fingerprint` | Fingerprint | See below; captured at plan time |
| `steps` | Step[] | Ordered; rollback has two |
| `destructive` | boolean | True for `snapshot.rollback` |
| `status` | PlanStatus | See state machine |
| `createdAt`, `expiresAt` | timestamps | `expiresAt = createdAt + planTtl` (default 15 min, FR-010) |
| `outcome` | `succeeded` \| `failed` \| `unknown` \| null | Set when apply ends |
| `outcomeMessage` | string \| null | Hypervisor message, secrets removed |
| `version` | integer | Compare-and-set counter for every status change |

**Step**: `{ index, kind, params, status: pending|running|succeeded|failed|skipped|unknown,
taskRef, startedAt, endedAt, message }`.

### Fingerprint (drift check)

Captured at plan time and recomputed at apply time. Apply is refused unless every field matches.

| Field | Why |
|---|---|
| `status`, `node`, `name`, `lock` | Catches state changes, migration, rename and locked VMs |
| `configDigest` | Catches config changes, when the adapter supplies a digest |
| `targetCounter` | infra-plane's per-target counter, bumped on every apply against the target. Catches a second plan whose target ended in the same visible state (two reboot plans: the VM is running again after the first) |
| `snapshotPresent` | Rollback only: the target snapshot still exists |

A missing VM at apply time is drift.

### Target counter

| Field | Type | Notes |
|---|---|---|
| `target` | `{ adapter, vmid }` | |
| `value` | integer | Incremented in the same transaction that claims a plan for apply |

### Plan state machine

```text
pending ──approve──▶ approved ──claim (CAS)──▶ applying ──▶ applied (outcome succeeded|failed)
   │                    │                         │
   │                    │                         └──restart while applying──▶ applied (outcome unknown)
   ├──reject──▶ rejected│
   ├──expire──▶ expired ◀┘ (approved but not yet claimed)
   └────────────────────┴──drift at claim──▶ invalid
```

- `pending`, `approved`: live. Every other state is final.
- **Expiry** is evaluated on read and on every transition: a live plan past `expiresAt`
  becomes `expired`.
- **Claim** is one transaction of two conditional writes:
  1. The plan moves from `approved` (with `version = v`, not expired) to `applying`, with
     `version = v + 1`.
  2. The target counter moves from the value recorded in the plan's fingerprint to that value
     plus one.

  If either write fails, nothing changes and the plan becomes `invalid` (counter) or the
  request is refused (plan version). Two applies of one plan: exactly one claim succeeds
  (FR-012). Two different approved plans on one VM applied at the same instant: exactly one
  claim succeeds, because both expect the same counter value.
- The drift check runs immediately before the claim. On mismatch the plan becomes `invalid`
  and no hypervisor call is made.
- **Restart rule**: at start-up, any plan left in `applying` is marked `applied` with outcome
  `unknown` and an audit entry. It is never retried automatically. The operator plans again
  after checking the live state.
- Rollback: step 1 (safety snapshot) must end `succeeded` before step 2 starts; otherwise
  step 2 is `skipped` and the outcome is `failed` (FR-013).
- **Audit ordering, not one transaction.** Audit stays outside the claim transaction, so
  audit can later move to another store (ADR-0011). After a successful claim and before any
  hypervisor call, the gate appends an `apply_change` intent entry. If that append fails, the
  plan ends `applied` with outcome `failed` and no hypervisor call is made. The outcome entry
  is appended when apply ends.

### Safety snapshot

The first step of every rollback plan creates a snapshot of the current state:

- Name: `ip-safety-` plus 8 random hex characters, unique on the VM.
- Description: the plan id and the snapshot being rolled back to.
- Memory state: never included, so the step is fast and works on every VM the adapter can
  snapshot.
- Safety snapshots accumulate. Snapshot deletion is out of scope for this slice; the
  operator removes old ones in the hypervisor's own tools.

### Approval

| Field | Type | Notes |
|---|---|---|
| `id` | URN | |
| `planId` | URN | One approval per plan |
| `decision` | `approve` \| `reject` | |
| `operator` | `{ subject, issuer, displayName }` | From the OIDC session |
| `planVersion` | integer | Plan version the operator saw; a stale screen cannot approve |
| `decidedAt` | timestamp | |

Only an operator session can create an approval. The agent surface has no approve operation.

### Audit entry

| Field | Type | Notes |
|---|---|---|
| `id` | URN | |
| `seq` | integer | Gap-free, assigned under a single-writer lock |
| `at` | timestamp | |
| `actor` | actor | Operator subject or agent key id; `anonymous` for refused unauthenticated calls |
| `surface` | `ui` \| `mcp` | |
| `tool` | string | For example `vm.list`, `plan_change`, `approve_plan`, `apply_change` |
| `target` | object \| null | |
| `args` | object | Redacted: keys matching the secret list are replaced with `"[redacted]"` |
| `planId` | URN \| null | |
| `outcome` | `allowed` \| `refused` \| `succeeded` \| `failed` \| `unknown` | |
| `reason` | string \| null | Refusal or failure reason |
| `prevHash` | hex | `hash` of entry `seq - 1`; genesis value for `seq = 0` |
| `hash` | hex | SHA-256 over the canonical JSON of every field above plus `prevHash` |

Append-only. The integrity check walks `seq` order, recomputes each `hash`, and reports the
first `seq` whose hash or link breaks (FR-017).

### Operator session

| Field | Type | Notes |
|---|---|---|
| `id` | random 256-bit, stored as a hash | Cookie holds the raw value |
| `subject`, `issuer`, `displayName` | string | From the ID token |
| `createdAt`, `expiresAt`, `lastSeenAt` | timestamps | Default lifetime 12 h, idle timeout 1 h |

### Agent key

| Field | Type | Notes |
|---|---|---|
| `id` | URN | Shown in the audit log as the actor |
| `name` | string | Operator-chosen label |
| `prefix` | string | First 8 characters, shown for identification |
| `secretHash` | string | SHA-256 of the full key; the key is shown once at creation |
| `createdBy` | operator subject | |
| `createdAt`, `revokedAt`, `lastUsedAt` | timestamps | |

## Validation rules (from the spec)

- Snapshot name: the adapter's rule (Proxmox: `[a-z][a-z0-9_-]+`, at most 40 characters, research R2), and unique on the VM at plan time.
- Snapshot description: plain text, at most 1,000 characters, stored and rendered as data.
- Plan TTL: 1 to 120 minutes; default 15 (FR-010).
- An action whose capability the adapter or the target VM does not support is refused at plan
  time with the reason (FR-022).
