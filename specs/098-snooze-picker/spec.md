# Feature Specification: Snooze quick choices and date picker

**Feature branch:** `claude/project-thread-k8jklu` · **Card:** TASK-120 · **Spec:** 098
**Status:** Final (bug card; its acceptance criteria are the scope, W4-OC-1).

## Context

Live test 5 (2026-12-12): snooze works and the audit log records the end time and reason, but
the form (`apps/web/app/components/inbox/disposition-form.tsx`) offers one native
`datetime-local` field. The operator asked for a date picker and quick choices: 1 hour,
12 hours, 24 hours, next week.

## Design decisions

- **D1. Quick choices.** A row of buttons (a single-select group): 1 hour, 12 hours,
  24 hours, Next week. "Next week" means next Monday at 09:00 in the deployment time zone
  (`IP_TIMEZONE`, as schedules use; the web already knows it or gets it from the existing
  settings/schedules view). Choosing one fills the same end-time value the form submits and
  shows it as text ("Until Mon 15 Dec, 09:00").
- **D2. Date picker.** "Pick a time" opens a calendar (the shadcn `Calendar` in a `Popover`,
  per ADR-0020, added to `packages/ui` if it is not there yet) plus a time field; the result
  fills the same end-time value. The native field is removed.
- **D3. One value.** Every path sets one end time (ISO with offset); the request and the
  audit entry are unchanged. End times in the past are refused in the form as today.
- **D4. Clock.** Quick choices compute from an injectable clock so tests are fixed-time
  (W4-OC-5).

## Acceptance criteria

1. The snooze form offers quick choices that include 1 hour, 12 hours, 24 hours and next week.
2. The snooze form offers a date picker with a time for any other end time.
3. A quick choice sets the same end time field that the audit log records.
