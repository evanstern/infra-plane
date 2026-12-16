# Plan 142

- `apps/web/app/components/shell/entity-frame.tsx`: brief props (`sentence`, `facts[]` with optional bar),
  Details disclosure, lock pill, Needs you slot, primary action + Actions menu slot.
- `apps/web/app/routes/estate.vms.$vmid.tsx` (and the other `estate.*.$x.tsx` layout routes): pass
  sentence, facts, details, actions; move the VM's six buttons into the menu.
- Inbox: an entity filter on the Inbox list API if not present (apps/api inbox route + core inbox
  service), and a small `NeedsYou` component in apps/web/app/components.
- Tests: entity-frame tests, VM route tests, e2e walks under e2e/ that press VM buttons.
- Screenshots to /mnt/project-files/declutter-build/task-185/ (1440 and 390, light and dark).
