---
number: 0006
title: LLM access through a provider port, with no vendor lock-in
date: 2026-12-08
status: Accepted
tags: [architecture, llm]
---

# ADR-0006: LLM access through a provider port, with no vendor lock-in

## Context

Model quality and pricing change fast, and sites run different gateways: OpenAI-compatible
proxies, LiteLLM, direct vendor APIs, local models. Some valuable features are
vendor-specific. For example, Anthropic's native citations work on every host of Claude
(Claude API, Bedrock, Google Cloud, Foundry) but do not transfer to other vendors' models,
and no gateway translates them.

## Decision

- All model calls go through an LLM provider port.
- The baseline adapter speaks the OpenAI-compatible Chat Completions API, which nearly every
  gateway and local runtime serves.
- Vendor-specific features (native citations, structured outputs, prompt caching) are
  optional capabilities an adapter may declare. The core never requires one.
- No feature may depend on a single vendor's model to function; vendor features may only
  improve a feature that already works without them.

## Consequences

- Citation handling must work model-agnostically (decided in a follow-up ADR).
- Model choice is deployment configuration.

## References

- Anthropic citations: https://platform.claude.com/docs/en/build-with-claude/citations
- LiteLLM Anthropic unified endpoint: https://docs.litellm.ai/docs/anthropic_unified
