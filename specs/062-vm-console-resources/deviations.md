# Deviations and open items: VM console and resource views (spec 062)

Phases 1 and 2 (T001 to T006). Plan, research and spec are unchanged.

## D1. The console flow is unverified against a live host

R1 and `packages/hypervisor-proxmox/src/console.ts` describe the flow: `POST /access/ticket` with the
console user, `POST .../vncproxy` with `websocket=1` (cookie plus CSRF header), then the
`vncwebsocket` upgrade with the cookie and `vncticket`. It is exercised only against the in-test
fixture server, whose behaviour is written from the same research (and from recollection of the
Proxmox API). It must be tried against a live host, with the operator's go-ahead (W2-OC-3), before
production use. Items the live run must confirm: the websocket subprotocol (`binary` is sent), that
the API token is refused on these routes (the fixture assumes it, per R1), the RFB version and
security types the console offers (3.8 or 3.7, VNC authentication), and the TLS behaviour with the
configured CA (the adapter passes `ca` and `rejectUnauthorized` to `ws`; not exercised, the fixture is
plain HTTP).

## D2. The VNC password is the vncproxy ticket: an RFB shim keeps it inside the adapter

The hypervisor's console socket is protected by VNC authentication whose password is the
per-session `ticket` from `vncproxy`. A noVNC client would have to be handed that ticket, which
breaks the rule that no credential reaches the browser (SC-002). The adapter therefore answers the
hypervisor's challenge itself (`src/rfb.ts`: single DES with bit-reversed key, run as two-key 3DES
because OpenSSL 3 does not ship single DES; checked against an independent `openssl` legacy-provider
vector) and presents the browser an RFB 3.8 socket that offers security type None. Consequences for
the core and web phases:

- The browser side of the pipe is a plain RFB 3.8 server with no authentication; noVNC must be
  configured without a password prompt. The server's session cookie, origin and operator checks are
  the only gate in front of it (they are required by FR-005 in any case).
- `ConsoleStream` frames are the raw RFB byte stream, in arbitrary chunking; the server pipes bytes,
  never parses frames.
- The fake console speaks the same browser-facing handshake (greeting, one security type None,
  SecurityResult OK) so tests and the demo exercise the same path.

## D3. `resizeDisk` returns a task id; a synchronous answer is handled

R2 says `PUT .../resize` returns a task id. My recollection of the PVE API viewer is that resize may
answer `null` (done synchronously). The adapter accepts both: a `UPID:` answer is returned as the
task; any other answer returns the synthetic ref `RESIZED:<node>:<vmid>:<disk>`, for which
`taskStatus` answers `ok` and `taskLog` is empty. Unverified; the live run decides which case is real.

## D4. Resize prechecks run in the adapter

The adapter reads `config` before the `PUT` and refuses with `PortError`: `Conflict` for a locked VM,
`NotFound` for an unknown disk, `Invalid` for a size that is not a whole number of GiB or not larger
than the current one. This is in addition to the gate's own shrink and ceiling refusal (T008); a
shrink never reaches the hypervisor from either layer.

## D5. Port shape

- Capabilities `resources`, `metrics`, `resizeDisk`, `console` and the four methods are **optional**
  on `HypervisorCapabilities` and `HypervisorPort` (absent reads as false), so no existing adapter,
  stub or fake needed a change and SC-003 holds structurally. Callers use `caps.x === true` and
  `hv.method?.()`; the fake and Proxmox adapters implement them.
- `openConsole(ref)` returns a `ConsoleHandle { connect(): Promise<ConsoleStream>; close() }`.
  `ConsoleStream` is `send(bytes)`, `onMessage`, `onClose(reason)`, `close()`. The adapter signs in
  and opens the proxy in `openConsole` (so `Forbidden`, `Conflict`, `NotFound` surface there) and
  opens the socket in `connect()`. Close reasons are short codes (`closed`, `vm-stopped` from the
  fake, `console-auth-failed`, `handshake-timeout`, ...).
- `vmMetrics(ref, timeframe)` keeps gaps as `null` per field; `cpuPct` is percent of all vCPUs.
  Timeframes are `hour | day | week` (the fake serves 60, 48 and 336 points; PVE serves its own
  resolution, 56 for the week fixture).
- The Proxmox adapter takes the console credential as `console: { user, password }` in its options
  (values from the composition root, per FR-002). Without it `capabilities().console` is false.

## D6. Demo seed

The fake hypervisor keeps the four demo VMs of the existing seed (many tests pin them). The R6
profiles sit on them: `demo-db` is over-allocated on CPU (p95 about 5% of 4 cores), `demo-ci` is
starved of memory (p95 about 92%) and carries the passed-through GPU `hostpci0`. quickstart step 2
speaks of a "demo media VM"; the core or server phase decides which VM hosts the media server
placement (the fake media server has two transcodes, one in software).

## D7. Existing code touched to keep the tree green after `vm.disk.grow` joined `PLAN_ACTIONS`

- `packages/core/src/app/gate.ts`: the exhaustive switches name `vm.disk.grow` beside the other
  actions this family does not handle yet (`supported` returns false; `prepare` and `callStep` throw
  the same "not a VM action" error). T008 replaces these with the real family.
- `packages/core/src/app/plan-display.ts`: label `Grow a disk of`.
- `apps/server/test/fixtures/mcp-tools-list*.golden.json` (five files): the `plan_change` action
  enum now lists `vm.disk.grow`. T010 reviews this against the agent-tool decision (FR-006 lists
  `propose_disk_grow` as its own operation); if `plan_change` must not offer the action, filter it in
  the tool's enum and revert these goldens.
- `packages/contracts/test/runtime.test.ts` and `wire.test.ts`: positional assertions on
  `PLAN_ACTIONS` (`slice(-2)`, length) adjusted; `vm.disk.grow` is appended last.

## D8. Dependency

`ws@8.23.1` (published 2026-11-27) and `@types/ws@8.18.2` (dev), added to
`packages/hypervisor-proxmox` only. Both versions were already in the lockfile as transitive
dependencies; the lockfile diff is the two importer entries. `@hono/node-ws` and `@novnc/novnc`
(R4) are for the server and web phases and are not added here.

## D9. Pre-existing failure

`pnpm lint:root` (biome over `docs/design/chat/round-1/src/base.css`) exits 1 on unmodified files;
it does not involve this change.

## Phase 3 (T007 to T010)

## D10. Right-sizing details R3 leaves open

- vCPUs are `cores * sockets`; the CPU proposal is `max(1, ceil(p95 * vCPUs / 0.6))` as a `cores`
  value. A point series spanning less than 3 days (first to last point) yields no CPU or memory hint.
- Severities (R3 gives none): `cpu-over` and `mem-under` are `info`; `mem-over` is `warning`, `critical`
  at p95 of 98% or more; `disk-full` is `warning`, `critical` at 95% or more.
- Memory hints are exclusive (over above 90%, under below 30%). `mem-over` proposes `ceil(memory * 1.5)`
  rounded up to a whole GiB; `mem-under` proposes `ceil(memory / 2)` MiB.
- Disk: TASK-43's forecast is not on this branch, so only R3's fallback is built: the hypervisor's
  used share of the VM's disk (`getVm().disk.used / max`, the boot disk). A hint at 90% or more
  proposes `newSizeGiB = ceil(first disk * 1.25)`. This rule reads the current state and needs no
  history, so the 3-day minimum does not apply to it. Joining a TASK-43 forecast is a later change.
- p95 is nearest rank over non-null points; gaps are ignored.

## D11. `vm.disk.grow` family

- `gate-disk.ts` is a separate family, owned ahead of the VM family; the gate lends it its VM
  fingerprint, counter and a task follower (`followTask`, the VM runner's body, now shared). The interim
  `vm.disk.grow` cases in the VM family's switches (D7) stay only to keep them exhaustive and are
  unreachable; the plan label in `plan-display.ts` is kept as written.
- Plan time needs `capabilities().resources` and `resizeDisk`. A size not larger than the current one
  (equal included) is refused as `vm.disk_shrink`; above `GateOptions.diskCeilingGiB` as
  `vm.disk_ceiling` (the ceiling itself is allowed; no option means no ceiling). An unknown disk is
  `precheck-failed`. The plan's params are `{ disk, newSizeGiB, fromSizeGiB }`; the step's are
  `{ disk, newSizeGiB }`. `GateErrorCode` gained the two refusal codes.
- Drift is the VM fingerprint (status, node, name, lock, config digest, counter); a resize changes the
  config digest, so a second plan made before the first applied is refused as drift.
- The timeline words the proposal as "disk grow".

## D12. Console sessions

- `createConsoleSessions({ hypervisor, audit, clock?, idleMs?, timers? })` returns
  `{ open(actor, vmid), active() }`; `open` returns a session with `send`, `onMessage` (one listener),
  `onClose`, `close(reason)` and `view()`. Reasons: `operator | idle | vm-stopped | error`; a remote end
  with a reason other than `vm-stopped` is `error` (the code is kept as `detail` in the close audit).
- Refusals are `ConsoleError` with a registry code: `forbidden` (not an operator), `console.busy`,
  `console.unavailable` (no capability, VM not running, sign-in refused, connect failed,
  `console-auth-failed`), `not-found`, `unreachable`. Refused opens are audited as `console.open`
  with outcome `refused`.
- `console-auth-failed` is caught only if the stream reports it while `open` is still setting up
  (two microtask turns after `connect()`). The Proxmox shim answers the hypervisor's challenge
  after `connect()` resolves, so in practice it arrives later and ends the session with reason
  `error` and detail `console-auth-failed`; the server phase should show that as unavailable. Unverified
  live (see D1).
- Audit: `console.open` (args `{ sessionId }`) and `console.close` (args `{ sessionId, reason,
  durationSec }`), surface `ui`, outcome `succeeded`, target `{ vmid }`, actor the operator. Frames
  never reach the audit service. Idle is 15 minutes (`CONSOLE_IDLE_MS`), reset by traffic either way.

## D13. Operations

- `plan_change` keeps `vm.disk.grow` in its enum, as `snapshot.delete` (spec 050) and the other
  actions sit there; the five goldens from D7 stay as T002 left them. `propose_disk_grow` is the
  dedicated door (`{ vmid, disk, newSizeGiB }`), `change` effect, never approves. Both are offered
  only where the adapter has the capability (`requires`).
- `get_vm_resources`, `get_vm_metrics` (timeframe default `day`), `get_rightsizing_hints` return
  `{ supported: true, ... }` or `{ supported: false, reason }`; the service is
  `OperationServices.vmResources` when set, else built over the hypervisor port. The four are in the
  default agent tool set (after `plan_change`), hence in the investigator set; not in the chat set. There is no console operation.
  The five tools/list goldens gained the four tools.

## Phases 4 and 5 (T011 to T015)

## D14. The websocket uses `ws` directly, not `@hono/node-ws`

The console upgrade is an HTTP `upgrade` event on the Node server, which Hono never sees, so
`apps/api/src/api/console.ts` exports `createConsoleUpgrade(deps)` and the composition roots
(`index.ts`, `dev.ts`) attach it with `server.on("upgrade")`. This keeps the gate (no `Authorization`
header, `Origin` equal to `IP_PUBLIC_URL`'s origin, live session, numeric vmid) before the upgrade
and testable over a real socket. Dependencies: `ws@8.23.1` and `@types/ws@8.18.2` (dev) in
`apps/api`, and as dev dependencies in `apps/server` for the tests; `@novnc/novnc@1.7.0` (published
2026-04-28) in `apps/web`. The lockfile diff is those importer entries, the `@novnc/novnc` package
and the two `@infra-plane/media-*` workspace links of `apps/server`.

## D15. Console error mapping (D12)

Refusals that the session service raises after the upgrade close the socket with code
`4000 + statusOf(code)` and the registry code as the reason (`4409 console.unavailable`,
`4409 console.busy`, `4404 not-found`, `4503 unreachable`, `4403 forbidden`); the reason never
carries more. Refusals before the upgrade (no session, agent key, wrong origin, bad vmid) are HTTP
401, 401, 403 `csrf-failed`, 400 with the error envelope, and are audited. A browser cannot read a
failed handshake or a close code through noVNC, so the page shows "Could not open a console" for any
close before the first frame. `console-auth-failed` arriving late (D12) ends the session as
`error`; the page then shows the console as closed.

## D16. Media placement and demo

Each configured media server names its entity (`vm:<vmid>` or `stack:<host>/<stack>`); a stack
resolves through the runtime inventory to the VM its host runs on (`createVmTranscodes`, core). A
server that cannot be read is listed as unreachable, never as zero transcodes. `IP_MEDIA=fake`
places one fake server on `vm:9003` (demo-ci, the GPU VM, D6).

## D17. Additions beyond the task text

- `GET /api/vms/capabilities` (audited as `vms.capabilities`) so the page shows the Resources tab,
  Console and Grow disk only where the adapter offers them; `GET /api/vms/:vmid/transcodes`.
- Config: `IP_PVE_CONSOLE_USER`, `IP_PVE_CONSOLE_PASSWORD` (`_FILE` too), `IP_MEDIA`,
  `IP_MEDIA_FILE`, `IP_DISK_CEILING_GIB`; wired into the gate (ceiling) and the Proxmox adapter.
- `ChartBlock` gained an `axis` prop (`date` default, `time` for HH:MM UTC); the existing block
  labelled days only, which made the hour and day timeframes unreadable.
- The fake console now answers ClientInit with a ServerInit (640x400) and the first update request
  with one raw frame, so a real noVNC client reaches "connected" and shows a screen.
- The VM tab order test now includes `resources` after `snapshots`.
- Commit note: the T011 commit alone does not build (the `createApp`, env and `index.ts` wiring
  landed in the T012 commit).
- No e2e was run (`e2e/vm-resources.spec.ts` is written only). The screenshots in
  `/tmp/task65-shots/` come from the dev server with the fake hypervisor.
