---

number: 0110
title: Model providers and roles, with a local-only mode
date: 2026-12-13
status: Accepted
tags: [architecture, llm, privacy]
---

# ADR-0110: Model providers and roles, with a local-only mode

## Context

ADR-0006 puts every model call behind one provider port, and the baseline adapter speaks the
OpenAI-compatible Chat Completions API. A deployment has one endpoint with two model names:
answer and judge. Card TASK-76 asks for two things:

- a privacy-sensitive deployment that runs on local models only;
- a model choice for each feature.

Small local models fit some jobs, such as drafts, and not others, such as the citation judge.

## Decision

1. **Providers and roles.** A deployment declares named providers. Each has an adapter, a URL, a
   key by secret reference, and tool-calling `auto`, `on` or `off`. Four roles map to a provider
   and a model: `answer`, `judge`, `tools` and `draft`. An unset role falls back to `answer`. The
   port's request purpose is the role, and a router in the core picks the provider and model.
2. **One adapter covers local servers.** The OpenAI-compatible adapter serves Ollama, llama.cpp,
   vLLM, LM Studio and gateways through documented presets. A native adapter can be added later
   as another adapter of the same port.
3. **Tool calling is probed, not assumed.** With `auto`, one small tool-call request decides
   whether a model can use tools. A model that cannot answers by retrieve-then-answer.
4. **Local-only locks the models.** With `localOnly`, a provider must resolve to a private
   address: loopback, RFC 1918, ULA or link-local, or CGNAT, which covers tailnets. This is checked
   at start, on save and at call time. Other integrations are not locked. Settings lists every
   integration that sends data off the LAN.
5. **The judge is measured, not trusted.** A judge check runs the judge role over shipped
   calibration cases and reports agreement. Below a configurable bar (default 0.9) the app warns
   and does not block.
6. **Configured in the app and by config.** A file (`IP_LLM_FILE`, also a realm section) holds the
   configuration, and app records are layered over it. The old `IP_LLM_*` variables still work as
   one provider named `default`.

## Consequences

- One deployment can mix models: a local model for drafts and a stronger one for the judge, or
  all local.
- Local-only is a guarantee about model calls only. The off-LAN report makes the rest visible
  instead of silently switching features off.
- A weak local judge is visible as a number, not as quietly wrong verification marks.
- More configuration surface. `docs/models.md` carries presets and a verify step for AI-guided
  setup.

## References

ADR-0006 (provider port), ADR-0010 (citations), ADR-0023 (tool loop), ADR-0043 (layered settings),
ADR-0115 (realm manifest); spec 122 (TASK-76).

## Operator decision

Accepted 2026-12-13 22:19Z. Evan chose the recommended option on all three TASK-76 cards: the OpenAI-compatible adapter with presets first, local-only locks model calls only, and per-role models with the judge checked by eval (warn, not block). This is what the ADR describes.
