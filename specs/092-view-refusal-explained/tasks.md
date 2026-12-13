# Tasks: View refusal explained

**Input**: [spec.md](spec.md), [plan.md](plan.md). Task TASK-115, spec 092.
Commit each task as `TASK-115 T0xx: <summary>`. Tests first.

- [x] T001 Reproduce: Inbox two-round refusal test, reused-ids test; record the root cause here
  - **Root cause.** With distinct call ids the record already keeps the refused later-round step
    (test "keeps both steps, the second refused" passes before any fix). The step vanishes only when
    the provider reuses a call id across rounds (`call_0` in round 1 and round 2): `callId` is the
    key of the web step list (the `data-tool` part id), of the stored results (`stored`), of
    handles (`${operation}/${callId}`) and of display ids, so two steps with one id collapse and the
    later one (the refused `plan_change`) is lost from the list. The reused-id test reproduces it:
    the record holds two steps with the same `callId`. Fix: the tool phase gives a repeated id a
    unique step id (`call_0~2`) and keeps the provider's id only in the round sent back to the model.
- [x] T002 Fix the record (D1), refusal content (D2), answer prompt refused list and rule (D3), web if needed
- [x] T003 `pnpm check` and record totals here

## Totals (T003)

`pnpm check --continue`: 332 of 332 turbo tasks successful (lint, typecheck, tests, build).
core 213 files / 2798 passed (5 skipped); server 108 files / 1010 passed; web 107 files / 1160 passed.
No golden fixture changed (the new prompt text only appears on profile turns the goldens do not pin).
