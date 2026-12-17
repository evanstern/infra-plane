# F. Assistant

Asking questions, getting cited answers, asking for changes, keeping what was learned.

## UC-F01 Ask a question and trust the answer

Actors: Owner; Assistant; Knowledge sources; Judge
Goal: "Answer me from my own sources, and show me where it came from."
Scenes:

- **S1 Ask in the panel (main).** Owner opens the panel ("Assistant", Ctrl or Cmd+J), types in "Ask a
  question", sends with Ctrl or Cmd+Enter. The answer streams, then shows its citations: documents
  with versions, live reads with their time, "App docs" with the release.
- **S2 Citation checked.** Each citation shows whether the judge verified it; an unsupported claim
  is marked.
- **S3 Live state.** "Is demo-ci short of memory?" is answered from a live read with the time it was
  read.
- **S4 Abstain.** A question no source answers gets "I could not find this in your sources", never a
  guess. A capture can turn it into a tracked question (UC-F06).
- **S5 Connection drops mid-answer (failure).** Open citations show as not verified.
- **S6 Model has no tools.** The assistant says "Tools not available" and answers from what it
  retrieves.
- **S7 History source.** "Why is X configured like this?" cites the commit or pull request that made
  it.

Rules: R1. Never answers past its sources.
Grounding: `docs/help/assistant.md`, `docs/help/citations-and-sources.md`, `docs/qa-retrieval.md`;
e2e `qa.spec.ts`, `provenance.spec.ts`, `history.spec.ts`.

## UC-F02 Use the assistant in the context of a page

Actors: Owner; Assistant
Scenes:

- **S1 Knows the page (main).** On 9001's page, "what's wrong here?" is answered about 9001 without
  naming it.
- **S2 Tools here.** "Tools here" lists "This view puts first" and the "Base set", each with its
  effect-class mark (none, "this view", "asks first", "makes a plan", "starts a run"). "Here I can"
  lists what it offers for the view.
- **S3 Panel stays across pages.** Owner moves to another page; the conversation stays, and the
  tools list updates without scrolling away.
- **S4 Docked or overlay.** The panel docks beside the page or floats over it, per Settings.

Grounding: `docs/help/effect-classes.md`, `docs/design/assistant/capabilities.md`;
e2e `assistant-panel.spec.ts`, `pass-through-tools.spec.ts`.

## UC-F03 Ask for a change in plain words

Actors: Owner; Assistant
Scenes:

- **S1 Plan block in chat (main).** "Take a snapshot of demo-web called before-upgrade" produces a
  plan block: title, state, one sentence, three facts ("2 more facts"), "Approve and run",
  "Approve only", "Reject", and a foot linking the plan page's tabs.
- **S2 Approve and run from chat.** The block shows "Step n of m" and the result.
- **S3 Destructive in chat.** "Roll back demo-web to before-upgrade": the block has no buttons, only
  a link to the plan page.
- **S4 Asks first.** A tool marked "asks first" (set a status note) shows a confirmation before it
  writes.
- **S5 Go to a page.** "Take me to the backups report" offers to open it; it opens only on yes.
- **S6 Refused by policy (failure).** A Cedar policy forbids the tool; the assistant says it is not
  allowed and names the policy reason.

Grounding: `docs/help/assistant.md`, ADR-0080; e2e `assistant-panel.spec.ts`.

## UC-F04 Work on the Ask page and find old conversations

Actors: Owner
Scenes:

- **S1 Ask page (main).** "Open in Ask" moves the conversation to `/ask/<id>`, with the history rail
  of earlier conversations beside it.
- **S2 New conversation.** "New conversation" starts a clean one.
- **S3 Conversations list.** `/conversations` lists every question asked, by operators and agents;
  opening one shows answers and citations.
- **S4 Narrow screen.** The rail opens as a dialog.

Grounding: chat history rail (TASK-36); e2e `qa.spec.ts`.

## UC-F05 Make an eval case from a conversation

Actors: Owner
Scenes:

- **S1 From an answer (main).** On a finished answer, "Make eval case" opens the case as formatted
  JSON in an editor that shows problems as typed; choose a set, confirm, "Add to set" (or
  "Download").
- **S2 From a rejected plan.** The case forbids that action; its "expect" must be filled before it
  validates.

Grounding: `docs/help/settings.md` (Answer quality); e2e `evals.spec.ts`.

## UC-F06 Capture what a conversation found

Actors: Owner; Knowledge sources (Akashic); Forge
Scenes:

- **S1 Capture a lesson (main).** Under the last answer, "Capture" > Lesson; the assistant drafts
  it; Owner edits; "Review" shows the exact entry; "Confirm" writes it; the settled line shows its
  URN and "Undo".
- **S2 Decision.** Same for a decision (context, options, choice, reasons).
- **S3 Runbook change.** Pick repository and path, edit; Review shows the diff; Confirm opens a draft
  pull request.
- **S4 Undo.** Undo removes the lesson.
- **S5 Not configured.** With no capture kinds, the menu is absent.
- **S6 Not the asker (failure).** Another operator, or an agent key, cannot capture from it.

Grounding: `docs/knowledge-capture.md`, ADR-0051; e2e `capture.spec.ts`.

## UC-F07 Let the assistant remember, on my terms

Actors: Owner; Assistant; Guard
Goal: "Remember this, but only after I've read it."
Before: Memory on (`IP_MEMORY`).
Scenes:

- **S1 Proposed, then accepted (main).** Owner tells the assistant a fact to keep; it proposes a
  note; it appears in the Inbox ("Memory note") and on `/memory` under Pending; Accept shows the
  exact note and asks once; it moves to Accepted; "Undo" stays 15 minutes.
- **S2 Cited later.** A later answer cites the accepted note with a link back.
- **S3 Drop.** Drop deletes; Undo restores it as pending.
- **S4 Renew.** An accepted note near expiry is listed in an Inbox item; Renew gives a full lifetime.
- **S5 Add a note yourself.** Under Pending, "Add a note".
- **S6 Needs your review.** A note from a tainted turn says "Needs your review"; Accept appears only
  after opening it.
- **S7 Blocked by the guard.** Only Drop is offered.
- **S8 Memory off.** The page says so; the assistant is not offered the tool.
- **S9 Pending is never cited.** A pending note never appears in an answer.

Real-production memory runs belong to the live test plan (test 56).
Grounding: `docs/help/memory.md`; e2e `memory.spec.ts`.

## UC-F08 Be protected from injected text

Actors: Owner; Assistant; Guard
Before: Guard on (`IP_GUARD`).
Scenes:

- **S1 Flagged tool result (main).** A tool returns text with an injection marker; the call shows
  "Flagged" with reasons; the turn is tainted; a plan from it needs full review (UC-B04 S6).
- **S2 Blocked message.** The owner's message is blocked: "The guard held this message back" with
  reasons.
- **S3 Blocked answer.** "The guard held this answer back".
- **S4 Guard down.** A closed stage flags with `guard-unavailable`; an open stage lets it through.
- **S5 Audit shows taint.** Every audit row of the turn carries the guard verdicts.

Grounding: `docs/help/guard.md`; e2e (fake guard markers).
