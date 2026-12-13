# Feature spec: What the app can do comes from the turn's tools, not from notes

**Task:** TASK-118 · **Spec:** 094 · **Created:** 2026-12-12 · **Status:** ready to build

## Why

Live tests 3 and 4: two answers said the app has no snapshot delete action and advised removing
snapshots by hand on the hypervisor. The claim came from older notes, written before snapshot delete
merged. The view in test 4 offered `snapshot.delete` as a plan kind, so the assistant held the means
to check. The citation judge marked the claim supported, because the note says it.

## What changes

### D1. A live "capabilities" source on every turn that has tools

- On a turn whose tool phase ran with a non-empty operation set (tool calling on), the answer path
  adds one live chunk, source `live:capabilities`, title "What the app can do on this view", built
  from what the turn actually offered:
  - the view's name (assist profile `name`, or "this page" with no profile);
  - the plan kinds `plan_change` may propose here (the profile's `planKinds`, or every plan kind when
    there is no profile scope), each with its one-line label if one exists;
  - the record writes offered (operation ids with their one-line description);
  - the read tools offered (ids only), and
  - one line: "Plan kinds not listed here may be offered on other pages: <kind>: <page names>" for
    plan kinds the view lacks (reuse spec 092's `profilesAllowingPlanKind`, if present on the
    branch; otherwise add it).
- The chunk is `kind: "live"`, as-of now (injected clock), and takes its handle like the context
  chunks (spec 042), after tool results. It is small: at most 1,500 characters; read-tool ids are
  dropped first if over.
- It is not added when tool calling is off (no operations were offered, so the turn cannot speak to
  them).

### D2. Prompt rule

- A numbered answer-prompt rule, on turns that carry the capabilities source: a claim about what the
  app can or cannot do (an action, a plan kind, a page) must cite the capabilities source. When a
  note says the app cannot do something the capabilities source lists, follow the capabilities
  source, say the note is out of date, and cite both with the existing disagreement form
  (`[Sa differs Sb]`, rule 3, where the live side wins).
- Do not advise doing by hand outside the app what the capabilities source lists.

### D3. Judge

- No judge change. The note still supports its own words; the answer now states the disagreement
  instead of the note's claim.

## Acceptance (from the card)

1. A claim about what the app can do rests on the operations and plan kinds offered in the turn, not
   on a note.
2. When a note contradicts the offered operations, the answer says the note is out of date.
3. A test reproduces the live case: a note that denies an action the view offers.

Tests assert what reaches the answer model (the capabilities chunk with `snapshot.delete` on the VM
profile, the rule, and the denying note as a document source) with the fake LLM; the model's wording
is not asserted. With the fake LLM scripted to answer with `[Sa differs Sb]`, the stored sentence
carries the disagreement and live provenance (ADR-0050).

## Out of scope

- Marking notes stale automatically.
