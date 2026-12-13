# Plan: Capabilities beat notes

**Task:** TASK-118 · **Spec:** [spec.md](spec.md)

## Files

- `packages/core/src/app/qa-capabilities.ts` (new): `buildCapabilitiesChunk({ profile, operations,
  planKinds, clock })` -> live chunk or null; size cap.
- `packages/core/src/app/qa.ts`: build after the tool phase when operations were offered; allocate
  with the context chunks.
- `packages/core/src/app/qa-prompts.ts`: the D2 rule, added only when the chunk is present (next free
  rule number).
- Plan kind labels: reuse any existing label map in core or contracts (grep PLAN_ACTIONS labels);
  else ids only.

## Tests (first)

- `packages/core/test/qa-capabilities.test.ts`: content per profile (VM profile lists snapshot.delete;
  Inbox lists vm.backup and names VM page for snapshot.delete); no chunk with tool calling off; cap.
- `packages/core/test/qa*.test.ts`: the live case — a fake document source note "the app has no
  snapshot delete action", VM profile turn; the answer prompt holds the capabilities chunk and the
  rule; scripted disagreement answer stores live provenance and the disagreement marker.
- Server goldens that pin prompts or handle numbering: regenerate only if they change, and check the
  diff is only this.
