# Proxmox fixture server

`pve-fixture-server.ts` is a small in-memory HTTP server that answers the Proxmox VE endpoints the
adapter uses. It exists so the hypervisor contract suite runs without a real host.

- Response shapes follow the PVE 9.3 API viewer and research note R2.
- No real host data is included. Node names (`pve-a`, `pve-b`), VM names, the token id
  (`infra-plane@pve!ci`) and the token secret are invented.
- The server listens on `127.0.0.1` on an ephemeral port and speaks plain HTTP. The client accepts
  an `http://` base URL for this purpose.
- Tasks progress by polling: each status or log request advances one step, so a task reads
  `running` first, then `stopped` with `OK` or an error. Logs grow by one line per step and start
  as the single `no content` placeholder.
- Simulated rules: a locked VM rejects writes with `VM is locked (...)`; shutdown of the
  `ignores-shutdown` VM ends in a failed task; a snapshot with memory state resumes running on
  rollback; other rollbacks leave the VM stopped.

## Console, resources and resize (spec 062)

- `POST /access/ticket` is the one route that takes no token: the console user and password
  (`console@pve`, invented) return an auth ticket and a CSRF token. `POST .../vncproxy` accepts only
  that cookie and CSRF header and refuses the API token, as the forum reports describe (research R1).
- `GET .../vncwebsocket` upgrades to a websocket that speaks RFB 3.8 with VNC authentication, the
  per-session ticket being the password, then sends `FIXTURE-SERVERINIT` after ClientInit and echoes
  later frames with an `ECHO:` prefix. **The console flow is unverified against a live host.**
- `GET .../config` carries cores, sockets, memory, balloon, sized disks, a cdrom, `hostpci0` and
  `usb0`; `GET .../rrddata` serves 60, 48 and 56 points for hour, day and week with a gap at the
  start; `PUT .../resize` takes an absolute `size=NG` and refuses a shrink.
- `GET /nodes/pve-b/hardware/pci` answers 403 so the address fallback is exercised.

Spec 108: `GET /nodes/{node}/storage` also serves `shared` and per-pool `total`/`used`;
`GET /nodes/{node}/storage/{storage}/rrddata` serves a month of daily points; `offlineNodes` makes
`GET /nodes` report a node offline.
