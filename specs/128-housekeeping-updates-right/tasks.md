# Tasks: Housekeeping names the right the pending updates list needs (spec 128)

- [x] T001 D1: Proxmox adapter maps a 403 on `apt/update` to a `Forbidden` naming `Sys.Modify` and the node path (`packages/hypervisor-proxmox/src/housekeeping.ts`).
- [x] T002 D2: housekeeping service keeps a refused read's message and shows it in the check detail (`packages/core/src/app/housekeeping/service.ts`).
- [x] T003 D3: node Overview Housekeeping panel shows updates as unknown with the reason beside disks and firewall (`apps/web/app/components/node-housekeeping.tsx`).
- [x] T004 D4: `docs/host-housekeeping.md` "Token rights" names `Sys.Modify`, what else it allows, and the fixed pveum example.
- [x] T005 D5: fake adapter `control.refuseUpdates(message)`; Proxmox fixture `refuseUpdates`.
- [x] T006 D5: tests for the adapter mapping, service detail, disks and firewall still evaluated, fake option, and web panel.
