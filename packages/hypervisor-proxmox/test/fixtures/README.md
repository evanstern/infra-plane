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
