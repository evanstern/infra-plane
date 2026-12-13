# Feature spec: Approve in chat without opening the raw change; a readable raw change

**Task:** TASK-116 · **Spec:** 093 · **ADR:** 0080 (supersedes ADR-0022 decision 8) · **Created:** 2026-12-12

## Why

Operator feedback, live test 3 (2026-12-12), approving a non-destructive snapshot plan in the chat
plan block. ADR-0022 decision 8 and spec 040 keep Approve disabled until the raw change section has
been opened. The operator no longer wants this:

1. The collapsed section already shows the first lines of the raw change, so for a small plan the
   whole change is visible before it is opened; the condition adds nothing.
2. It puts one more step between the request and the result. The operator wants to trust that the
   plan card states what was asked, and to open the raw change only as a check.

The operator also asked that the raw change be formatted for reading. Today parameters are printed
with `JSON.stringify` (`packages/ui/src/components/ds/plan-card.tsx`).

## What changes

### D1. ADR-0080 supersedes ADR-0022 decision 8

- New `docs/adr/0080-chat-approval-without-raw-change.md` (format in `docs/adr/README.md`), status
  Accepted, deciders: the operator (feedback 2026-12-12, card TASK-116). It records the two reasons
  above, verbatim in substance.
- Decision: a non-destructive plan can be approved in the chat plan block directly; the raw change
  stays available, closed by default, in the plan block and on the plan page.
- **Destructive plans (AC 5):** unchanged. A destructive plan is approved only on the plan page,
  after its acknowledgement step; the chat shows it compact with a link and no approve control. The
  operator said nothing about destructive plans, so the earlier rule stands.
- Approval stays the operator's own click; the gate is the enforcement point; apply stays separate.
- ADR-0022 is not rewritten. Add ADR-0080 to the ADR index if `docs/adr/README.md` keeps one, and a
  "Superseded in part by ADR-0080 (decision 8)" note only if the README's process allows status notes
  on accepted ADRs; otherwise leave ADR-0022 untouched.

### D2. Approve no longer waits on the raw change

- The plan block's Approve is enabled for a non-destructive plan whose status allows approval,
  without opening the raw change. The "open the raw change first" reason text is removed.
- Any server or gate check tied to "raw change opened" (if one exists) is removed in the same way;
  if the check is UI-only, only the UI changes.
- The design gallery (`apps/web/app/routes/design.tsx`) lede and examples, spec 040 references in
  docs, and tests that asserted the disabled state are updated.

### D3. The raw change shows formatted, labelled values

- Parameters (plan params and each step's params) render as a definition list: one row per key,
  the key as a label, the value formatted: strings plain, numbers and booleans as text, `null` as
  "none", arrays as comma-separated values (or one per line when longer than 3), nested objects as an
  indented sub-list (one level; deeper levels as compact JSON). Keys keep their order.
- The adapter's own command or diff, when the plan has one, shows as today (mono, verbatim).
- The collapsed preview (first lines) uses the same formatting as text lines `key: value`, so the
  first lines still read on their own.
- Mono font for values, no new colour tokens (design-system rules; run the token check).

## Acceptance (from the card)

1. A new ADR supersedes ADR-0022 decision 8 and records the operator's two reasons.
2. Approve on a non-destructive plan block is enabled without opening the raw change.
3. The raw change stays available in the plan block and on the plan page, closed by default.
4. The raw change shows parameters as formatted, labelled values, not one line of JSON.
5. The ADR states the rule for destructive plans.
