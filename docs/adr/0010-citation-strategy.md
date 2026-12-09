---

number: 0010
title: App-owned citations with three-level validation
date: 2026-12-08
status: Accepted
tags: [knowledge, llm]
---

# ADR-0010: App-owned citations with three-level validation

## Context

Answers from the knowledge layer (ADR-0007) must cite their sources. ADR-0006 forbids depending
on one LLM vendor. Native citation features differ by vendor:

- **Anthropic** cites supplied documents. Its citations work on every host of Claude, but not
  on other vendors' models.
- **Cohere** cites supplied documents with answer-span offsets.
- **Mistral** returns reference ids only.
- **OpenAI `file_search` and Gemini grounding** cite only their own hosted retrieval.

No gateway translates citations between vendors.

Evidence on citation quality:

- **ALCE** (EMNLP 2023): about half of one dataset's answers lacked full citation support.
- **Wallat et al.:** up to 57% of citations were post-rationalized.
- **VeriCite:** NLI verification measurably improves citation quality.

A valid pointer is therefore not proof of support, even with native citations.

## Decision

1. **One internal citation model.**
   - Every chunk supplied to the model in a turn gets a short handle (`S1`, `S2`, …).
   - A handle maps to the source adapter, the item id, a reference to the original at a version
     (ADR-0007) and the chunk text.
   - A citation is a handle plus the span of the answer it supports.
2. **Inline markers.** The model writes `[Sn]` after each claim. The app parses the markers
   out of the stream. This works with any model behind the OpenAI-compatible baseline and
   streams naturally.
3. **Three levels of validation:**

   | Level | Check                                                                       | When                                            |
   | ----- | --------------------------------------------------------------------------- | ----------------------------------------------- |
   | 1     | Every cited handle was supplied to the model in this turn                   | Every answer, before display                    |
   | 2     | Any quoted text matches the chunk text                                      | Every answer, before display                    |
   | 3     | The cited chunk supports the claim, judged by a small model or an NLI model | Every answer, in the background after streaming |

4. **Visible results.**
   - Each citation chip shows supported, unsupported or checking.
   - A factual sentence with no citation is flagged.
   - Hovering a chip shows the snippet, the source, the version and last-updated time, a
     **stale** badge when the source changed since the cited version, and a link to the
     original.
5. **Abstain.** When no retrieved chunk supports an answer, the reply says so instead of
   answering uncited.
6. **Native citations are deferred.** An LLM adapter MAY later declare native citations as an
   optional capability (ADR-0006). It maps them into the same internal model, and level 3
   still runs.

## Consequences

- Citation quality does not depend on the model vendor or the gateway.
- Level 3 costs one small-model call per cited claim on every answer. The check runs off the
  critical path, so it does not slow the answer.
- The level-3 judge is itself reached through the LLM provider port. It can be a different,
  cheaper model than the answering model.
- Citation records join the per-answer audit trail of ADR-0007.

## References

- Gao et al., "Enabling Large Language Models to Generate Text with Citations" (ALCE),
  EMNLP 2023: https://arxiv.org/abs/2305.14627
- VeriCite, SIGIR-AP 2025: https://arxiv.org/abs/2510.11394
- Wallat et al., "Correctness is not Faithfulness in RAG Attributions":
  https://arxiv.org/abs/2412.18004
- Qi et al., MIRAGE (model-internals attribution), EMNLP 2024: https://arxiv.org/abs/2406.13663
- Pydantic AI citations model: https://pydantic.dev/docs/ai/core-concepts/citations/
- Anthropic citations: https://platform.claude.com/docs/en/build-with-claude/citations
- Cohere RAG citations: https://docs.cohere.com/v2/docs/rag-citations
