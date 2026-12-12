# Feature spec: A plan the view refuses is explained, and stored as a refused step

**Task:** TASK-115 · **Spec:** 092 · **Created:** 2026-12-12 · **Status:** ready to build

## Why

Live test 3: the operator asked the Inbox assistant for a VM snapshot. The Inbox profile allows
`vm.backup` plans only (spec 042), so `plan_change snapshot.create` was refused with reason
`not allowed on this view` (`NOT_ALLOWED_ON_VIEW`, `packages/core/src/app/qa-tools.ts`). The refusal
was right. But:

1. the answer did not say the request was refused, or why;
2. it offered to draft the plan, which this view cannot do, and did not name the VM page;
3. the stored answer listed the `get_vm` step only. The refused `plan_change`, made in a later tool
   round, is in the audit log but not in the answer record's `toolCalls`.

Live test 4 on the VM page: a `plan_change` refused for a duplicate snapshot name was stated plainly
and stored as a refused step. So the defects are specific to the view refusal, or to a refusal in a
later tool round.

## What changes

### D1. Find and fix why the later-round refused step is missing from the record

- Reproduce first, in a core test with the fake LLM: Inbox profile, round 1 `get_vm`, round 2
  `plan_change {action: "snapshot.create", ...}`. Assert the answer record's `toolCalls` holds both
  steps, the second with `state: "refused"` and summary `not allowed on this view`.
- Also run the same case with the provider reusing call ids across rounds (round 1 and round 2 both
  `call_0`), which some OpenAI-compatible gateways do. Steps, stored results, handles and the web
  step list must not collapse two calls that share an id: when a round's call id was already used
  in this turn, the tool phase gives the step a unique id (for example `call_0~2`) and keeps the
  provider's id only for the round sent back to the model.
- Fix whatever the reproduction shows. Record the root cause on the card (the orchestrator does the
  card edit; put it in the final report and in `tasks.md`).

### D2. The refusal tells the model where the plan can be proposed

- The refused tool result's content (what the model reads) names the views whose profile allows that
  plan kind, by profile `name`, for example:
  `refused (forbidden): plan_change snapshot.create is not allowed on this view; the plan kinds here are vm.backup. A snapshot.create plan can be proposed from: VM page. Tell the operator it was refused and where to propose it; do not offer to draft it here.`
  The list comes from the assist profiles (`packages/core/src/app/assist/profiles.ts`), never
  hard-coded per kind. "Page" is appended to the profile name. When no profile allows the kind, the
  sentence says no page proposes it in chat.
- The step summary stays `not allowed on this view` (audit and UI unchanged).

### D3. The answer states the refusal and does not offer what the view cannot do

- The answer model must see refused steps. If it already gets them (live test 4 suggests a path),
  make sure a view refusal reaches it with D2's text; if not, add the refused steps of this turn to
  the answer prompt as a short, uncited "Refused this turn:" list (not a source, no handle).
- A rule in the answer prompt on turns with a profile (beside the spec 040 plan rule): when a call
  was refused as not allowed on this view, say so in one sentence and name the page from the refusal;
  never offer to draft, propose or apply a plan kind this view does not allow. The view's allowed
  plan kinds are stated in that rule so the model can check its own offer.

## Acceptance (from the card)

1. When `plan_change` is refused as not allowed on this view, the answer states the refusal and names
   the page where that plan can be proposed.
2. The answer does not offer to draft a plan that the view cannot propose.
3. The refused call is stored on the answer record and shows as a refused step.
4. A test reproduces the live case: a snapshot request on the Inbox profile, with the refusal in a
   later tool round.

For AC 1 and 2, tests assert on what reaches the model (refusal content, answer prompt rule and
refused-steps list) with the fake LLM; the model's wording is not asserted. An eval case is not
required (the demo eval set has no profile turns).

## Out of scope

- Moving the operator to the VM page automatically (`ui.navigate` is the model's choice).
- Changing which plan kinds a profile allows.
