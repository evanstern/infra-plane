---
id: TASK-113
title: 'Citation judge: a sentence with several citations gets wrong level-3 verdicts'
status: Done
assignee:
  - '@claude'
created_date: '2026-12-12T03:41:00Z'
updated_date: '2026-12-12T20:12:29Z'
labels:
  - bug
  - cited-qa
dependencies: []
priority: medium
ordinal: 109000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found 2026-12-12 in the first live test of assistant tool calling in production. The answer was correct. Its last sentence made one claim about six VMs and cited six tool readings, one reading per VM. judgeOne in packages/core/src/app/qa-judge.ts sends the whole sentence as the claim, with one cited excerpt per call. No single excerpt supports a claim about all six VMs. Result on the record: one citation is unsupported, and five are not-verified with reason parse. Two defects show here. First, a claim that rests on several citations together is judged against each citation alone. Second, five judge replies did not start with SUPPORTED or UNSUPPORTED. The replies are not kept, so the cause is unknown. Each excerpt was the raw JSON of one tool result, and the judge call allows 256 tokens.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A correct sentence that cites several readings, where each reading supports one part of the claim, shows no unsupported and no not-verified citation
- [x] #2 A test reproduces the live case: one sentence about six VMs that cites six single-VM readings
- [x] #3 A citation that supports no part of its sentence still gets the unsupported verdict
- [x] #4 A judge reply that cannot be parsed is logged, and the cause of the five parse verdicts is recorded on this card
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 090 (specs/090-judge-multi-citation): shared-claim judging for sentences with 2+ citations (PARTIAL counts as supported there), one retry with a larger budget on an empty reply, unparsed replies logged via onJudgeUnparsed -> console.warn. One sonnet dispatch.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-12, live test 2: two more cases on the production record. A sentence with two citations, where each citation supports one half of the sentence, got unsupported on both. A sentence that compares readings (the most recent reading is the one above) got unsupported against its one citation.

Probable cause of the five parse verdicts (AC #4): the replies were not kept, so it cannot be proven from the record. The OpenAI-compatible adapter maps a reply with null content (token budget used up, as a reasoning model does when it thinks past JUDGE_MAX_TOKENS=256) to an empty string, and parseJudgeVerdict('') is not-verified/parse. The excerpts were raw JSON tool results and the claim spanned six VMs, which invites long reasoning. The new warn log line (answer id, handle, empty or reply prefix) confirms or rules this out on the next production run. Follow-up not in scope: a sentence comparing one reading with an earlier one ('the most recent reading is the one above') cites one excerpt that cannot carry the comparison; that is a prompt rule for the answering model.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Spec 090. Sentences with 2+ distinct citations are judged with a shared-claim prompt (an excerpt that supports one part and contradicts none is supported; PARTIAL counts as supported there). An empty judge reply gets one retry with max(1024, 4x budget). Unparseable replies go to onJudgeUnparsed, logged by the server with console.warn. Tests reproduce the six-VM live case, two halves, no-part unsupported, retry and deadline. Probable cause of the parse verdicts is in the notes.
<!-- SECTION:FINAL_SUMMARY:END -->
