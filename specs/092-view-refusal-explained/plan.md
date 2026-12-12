# Plan: View refusal explained

**Task:** TASK-115 · **Spec:** [spec.md](spec.md)

## Files

- `packages/core/src/app/qa-tools.ts`: unique step ids per turn when the provider reuses ids (keep
  the provider id in `rounds`); refusal content per D2 using a helper over the assist profiles.
- `packages/core/src/app/assist/profiles.ts` (or a sibling): `profilesAllowingPlanKind(kind)` -> names.
- `packages/core/src/app/qa.ts` / `qa-prompts.ts`: refused steps reach the answer prompt; the D3 rule.
- Web: only if the step list keys by call id and collapses duplicates; then key by the unique id.

## Tests (first)

- core: Inbox profile, two rounds, refusal in round 2 -> record has both steps, second refused
  (AC 3, 4); same with reused call ids; refusal content names "VM page"; a kind no profile allows;
  the answer prompt on that turn holds the refused list and the rule with the view's plan kinds.
- existing tool-phase, profile and golden tests stay green (regenerate goldens only if the prompt
  text they pin changed, `UPDATE_GOLDEN=1` twice, and check the diff is only that text).
