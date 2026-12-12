---
id: TASK-113
title: 'Citation judge: a sentence with several citations gets wrong level-3 verdicts'
status: To Do
assignee: []
created_date: '2026-12-12T03:41:00Z'
updated_date: '2026-12-12T03:42:00Z'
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
- [ ] #1 A correct sentence that cites several readings, where each reading supports one part of the claim, shows no unsupported and no not-verified citation
- [ ] #2 A test reproduces the live case: one sentence about six VMs that cites six single-VM readings
- [ ] #3 A citation that supports no part of its sentence still gets the unsupported verdict
- [ ] #4 A judge reply that cannot be parsed is logged, and the cause of the five parse verdicts is recorded on this card
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-12, live test 2: two more cases on the production record. A sentence with two citations, where each citation supports one half of the sentence, got unsupported on both. A sentence that compares readings (the most recent reading is the one above) got unsupported against its one citation.
<!-- SECTION:NOTES:END -->
