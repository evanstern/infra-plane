# Feature Specification: Knowledge capture

**Feature branch:** `claude/project-thread-k8jklu` · **Card:** TASK-53 · **Spec:** 072
**Status:** Draft. Open questions asked by decision card (W3-OC-1): how a captured lesson or
decision is approved (recommended: one confirmation card with Undo; a new ADR-0051 supersedes
ADR-0011 §8's plan-gate rule for knowledge writes); where "open a research task" goes on
abstain (recommended: an inbox item). Built on the recommended answers.

## Context

ADR-0011 defines lesson and decision record types and says durable knowledge is born in its
final home: lessons and decisions in the knowledge engine, runbook changes as a pull request.
It routes lessons and decisions through the plan → approve → apply gate (ADR-0009). Record
writes asked for in chat already use one confirmation with a preview and an inverse for Undo
(spec 040, effect class `record`). Spec 070 added a read-only `ForgeHistoryPort` with a GitHub
adapter. Akashic serves `add_knowledge`, `get_knowledge` and `delete_knowledge`. The design
puts "Capture" on a conversation and "open a research task" on abstain
(docs/design/product/SPEC.md §14.5). Lanes C and D need the forge write side (TASK-61, 63, 57).

## Outcome

A resolved conversation can become a lesson, a decision record or a runbook-change pull
request, approved by the operator. An abstained question can become a research item. Nothing
is left only in chat.

## Design decisions for this spec

- **D1. Capture.** A "Capture" action on a conversation (Ask and the assistant panel) offers
  three kinds: lesson, decision, runbook change. The assistant drafts the content from the
  conversation with citations kept as links (record URNs and source references); the operator
  edits the draft before confirming.
- **D2. Lessons and decisions (operator's pick, recommended).** Written to the knowledge store
  after one confirmation that shows the exact entry (title, body, tags, source links). The
  write declares a preview and an inverse (delete) so Undo works for 15 minutes, as spec 040
  confirmations do. Operations `knowledge.capture_lesson` and `knowledge.capture_decision`,
  effect class `record`, operator-only for agents (as inbox writes are). ADR-0051 records this
  and supersedes ADR-0011 §8's gate rule for knowledge writes only; infra writes keep the plan
  gate.
- **D3. Knowledge-store port.** `KnowledgeStorePort` in core: `put(entry)`, `get(id)`,
  `delete(id)`, `capabilities()`. First adapter: Akashic (`add_knowledge`, `get_knowledge`,
  `delete_knowledge`, tags `infra-plane:lesson` / `infra-plane:decision`), reusing the Akashic
  client of `catalog-akashic`. A fake adapter for tests and demo. Lesson and decision record
  schemas (ADR-0011) are versioned in core; a URN per record.
- **D4. Runbook changes.** A runbook change is a pull request through a forge write side:
  `ForgeChangePort` (`openPullRequest({repo, base, branch, title, body, files: [{path,
  content}]})` returning the PR's number and URL; `draft: true` by default). GitHub adapter
  via the REST git data API (create blob, tree, commit, ref, then the pull request). The
  operator picks the repository (from a configured list) and the file; the assistant drafts the
  new file content; the confirmation shows a diff (the existing `diff` display block). Opening
  the PR is the confirmed write (effect class `record`); the review on the forge is the real
  gate. The PR body links back to the conversation. Undo is not offered (closing a PR is left
  to the forge); the confirmation says so.
- **D5. Research items (operator's pick, recommended).** On an abstained answer, "Open a
  research item" creates an inbox item of a new kind `research.open` with the question, the
  sources searched, and the abstain reason; no confirmation needed beyond the click (it is the
  operator's own inbox), dismissable as other items. Registered through the inbox item-kind
  registry with its evidence component.
- **D6. Configuration.** `IP_KNOWLEDGE_STORE` (`akashic` or `fake`; `akashic` reuses
  `IP_AKASHIC_URL`/`IP_AKASHIC_TOKEN`); `IP_CHANGE_REPOS` (owner/name list a runbook change may
  target) reusing `IP_GITHUB_TOKEN` and `IP_GITHUB_API_URL`; docs state the extra token scope
  (Contents write, Pull requests write). Unset: the matching Capture kinds are hidden.
- **D7. Audit.** Every capture is audited with the conversation id and the created record URN
  or PR URL; the conversation shows a settled line linking to it.

## User stories

1. As the operator, after a useful conversation, I capture a lesson in two clicks, check it,
   and find it later cited from Akashic.
2. As the operator, I capture a decision with its reasons and sources.
3. As the operator, I turn a fix we found into a draft pull request against the runbook, with
   a diff I approve first.
4. As the operator, when the answer is "no source", I open a research item so the gap is
   tracked.

## Functional requirements

- FR-001 Capture action and draft editor in Ask and the panel (D1).
- FR-002 Lesson and decision operations with preview, confirmation, Undo, audit (D2, D7).
- FR-003 `KnowledgeStorePort`, Akashic and fake adapters, record schemas and URNs (D3).
- FR-004 `ForgeChangePort`, GitHub and fake adapters, draft PR with files; diff confirmation
  (D4); contract tests on recorded fixtures.
- FR-005 `research.open` inbox kind and the abstain action (D5).
- FR-006 Configuration and docs (D6), written for AI-guided setup.
- FR-007 ADR-0051 (D2).
- FR-008 e2e on the demo: capture a lesson (confirm, see the settled line, Undo); open a
  runbook-change draft PR on the fake forge; open a research item from an abstained answer.

## Acceptance criteria

1. A lesson and a decision captured from a conversation land in the knowledge store after one
   confirmation, with Undo, and are audited.
2. A runbook change opens a draft pull request through the forge port after a diff
   confirmation; the conversation links to it.
3. An abstained answer can open a research item in the inbox.
4. ADR-0051 is Accepted; the GitHub change adapter passes its contract tests.

## Out of scope

- Live writes to the operator's Akashic or GitHub: build uses fakes and fixtures (W3-OC-3).
- Forgejo change adapter (later, same port).
- Agent-authored PRs without an operator (TASK-57 builds on this port).
