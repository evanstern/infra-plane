# Plan: Approve in chat without opening the raw change

**Task:** TASK-116 · **Spec:** [spec.md](spec.md)

## Files

- `docs/adr/0080-chat-approval-without-raw-change.md` (+ README index row if there is an index).
- `packages/ui/src/components/ds/plan-card.tsx`: drop the opened-state gate on Approve; a
  `RawParams` component (definition list) used for plan params and step params; `rawLines` builds
  `key: value` lines for the collapsed preview.
- `apps/web`: the chat plan block wiring (grep for the opened state / reason text), plan page raw
  change uses the same component; `routes/design.tsx` gallery text and examples.
- Server/core only if a "raw opened" flag is checked there (grep `rawOpened|raw_opened|opened`).
- Docs mentioning the condition (grep "raw change" in docs/).

## Tests (first)

- `packages/ui/test/plan-block.test.tsx`, `plan-previews.test.tsx`: Approve enabled without opening;
  destructive still has no approve control; raw change closed by default; params render as labelled
  rows (string, number, boolean, null, array, nested object); preview lines `key: value`.
- `apps/web/test/qa-plans-chat.test.tsx`: approve from chat without opening the raw change.
- e2e (`e2e/*.spec.ts` that open the raw change before Approve): stop opening it where it was only
  to enable Approve; keep one assertion that the raw change opens and shows labelled params.
