# Plan: spec 110 (TASK-110)

- **D1.** Port + contract suite in core (copy the shape of `ports/storage.ts` and its contract).
- **D2.** Adapter in `packages/hypervisor-proxmox/src/housekeeping.ts`, exported (needs the PVE
  client; storage on branch task-108 does the same, so follow `createProxmoxStorage` if present on
  main, else build the client from the parsed hypervisor config). Fixture routes.
- **D3.** Fake: `packages/host-housekeeping-fake` (new package) or inside `hypervisor-fake`; choose
  the one that keeps package boundaries simple; record the choice.
- **D4.** Core `packages/core/src/app/housekeeping/service.ts`: reads, check source (R4), view
  model for the panel, refresh apply.
- **D5.** Gate family `housekeeping` (copy the `host.patch` family of spec 063: plan, fingerprint,
  operator-only, apply, timeline, audit). `PLAN_ACTIONS` gets `node.updates.refresh` last.
- **D6.** Server: config keys, wiring (`apps/server/src/housekeeping-wiring.ts`), health check
  source registration, HTTP route `GET /api/nodes/:node/housekeeping`, operation, demo.
- **D7.** Web: node Overview Housekeeping panel with the plan button.
- **D8.** ADR-0093; docs.
