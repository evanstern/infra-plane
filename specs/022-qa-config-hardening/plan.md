# Implementation Plan: Q&A config and wiring hardening

**Branch**: `task-26-qa-config-hardening` | **Date**: 2026-12-10 | **Spec**: [spec.md](spec.md)

## Summary

Map gateway and Akashic auth refusals to `PortError("Forbidden")`, serve a cached `/readyz` (OC-4),
refuse fakes and a wrong `IP_LLM_URL` at start-up, require every Q&A factory, and document it.

## Technical Context

**Language/Version**: TypeScript, Node 26 (ADR-0012); Hono server

**Primary Dependencies**: none new (`@modelcontextprotocol/sdk` already used by source-akashic)

**Testing**: vitest — `packages/llm-openai/test/`, `packages/source-akashic/test/`,
`packages/core/test/qa*.test.ts`, `apps/server/test/` (config, wiring, app routes)

**Project Type**: monorepo — `apps/server`, `packages/llm-openai`, `packages/source-akashic`,
`packages/core` (one message path), docs

**Constraints**: runbook footprint — `apps/server/src/{config,qa-wiring,app}.ts`,
`packages/llm-openai/src/adapter.ts`, `packages/source-akashic/src/index.ts`, `docs/deploy.md`.
Additions: `apps/server/src/{web,dev}.ts` (reserve `/readyz`), `apps/server/src/index.ts` (pass
probes), `packages/core/src/app/qa.ts` (the `Forbidden` message), spec 007 notes.

## Constitution Check

Checked against `.specify/memory/constitution.md` v1.0.0.

- **I. No site-specific or personal data**: PASS. `/readyz` returns check words only.
- **II. Ports and adapters**: PASS. Probes live on the adapters' concrete types and in the
  composition root; the core ports are unchanged. `Forbidden` is an existing port error code.
- **III. Gate every write at the tool**: PASS. `/readyz` is read-only.
- **IV. Cite or abstain**: PASS.
- **V. Vertical slices, done in full**: PASS.

Post-design re-check: PASS.

## Design

- **OpenAI adapter**: in the response check, `401 | 403` → `throw new PortError("Forbidden",
  \`model gateway refused the credentials (status ${status})\`)`, before the generic
  `Unreachable`; a `PortError` is never retried (already so). Export `probe(deadline: Date):
  Promise<void>` on the object `createOpenAiLlm` returns (extend its return type, e.g.
  `LlmProviderPort & { probe }`): `GET <base>/models` with the same headers and deadline; 401/403
  → `Forbidden`; other non-OK or network failure → `Unreachable`.
- **Akashic adapter**: detect auth refusal from the MCP SDK (its `UnauthorizedError`, or an HTTP
  error whose status/code is 401 or 403 — check the installed SDK) in `connect` and `call`, and
  throw `PortError("Forbidden", "akashic refused the token (status N)")`. The in-process MCP
  replay cannot return an HTTP status: test with a local HTTP stub that answers 401/403, and check
  what the installed SDK does on 401 (it may start an auth flow rather than throw; the adapter
  passes a static token provider, so make sure a 401 ends as an error, not a retry loop). Export `probe(deadline)`
  calling `list_repos` through `call`, so it bypasses the link-base failure cache.
- **Core `qa.ts`**: where the stream error is classified, a `Forbidden` error →
  `stopped("model-unavailable", "model-unavailable", "The model gateway refused its credentials. Check IP_LLM_API_KEY.")`.
- **`qa-wiring.ts`**: make every `QaAdapterFactories` field required; remove the fake fallbacks;
  update the header comment. `buildQaPorts` also returns `probes: { gateway?: (deadline) =>
  Promise<void>; akashic?: (deadline) => Promise<void> }` from the real adapters it built
  (absent for fake or unset). Factory return types are `LlmProviderPort & { probe?: … }` and
  `ContextSourcePort & { probe?: … }`: `probe` is optional, so test fakes fit.
- **Readiness (`app.ts`)**: a small `readiness(probes, clock)` helper (in `app.ts` or a new
  `apps/server/src/readiness.ts`) runs each probe with a 2 s deadline, maps the result to
  `ok | unreachable | unauthorized` (`Forbidden` → `unauthorized`), `not-configured` when absent,
  and caches the whole result for 30 s. Single-flight: keep the in-flight promise and hand it to
  concurrent callers; clear it when it settles. Route `GET /readyz` before the store guard (extend the
  guard's bypass to `/readyz`). 200 when every present check is `ok`, else 503.
- **Reserved paths**: add `/readyz` beside `/healthz` in `web.ts` and `dev.ts`.
- **`config.ts`**: in the cross-field checks, push problems for `NODE_ENV=production` with
  `IP_LLM_KIND=fake` or `IP_FAKE_SOURCE` parsed true, and for `IP_LLM_URL` whose path ends in
  `/chat/completions` (trailing slash tolerated).
- **Docs**: `docs/deploy.md` — the `IP_LLM_URL` row and the gateway paragraph (API base, `/v1`
  example, adapter appends `/chat/completions`); a `/readyz` paragraph next to the health check;
  a note that `qa.ask` is audited `succeeded` on acceptance; a short "Live adapter tests"
  section listing every `IP_TEST_*` variable the test files read (grep `packages/*/test`).
- **`deploy/compose.yaml`**: add `IP_QA_JUDGE_MAX_TOKENS: ${IP_QA_JUDGE_MAX_TOKENS:-}` beside
  `IP_QA_MAX_TURNS`, and check every other Q&A row of `docs/deploy.md` is passed through.
  `bash scripts/check-compose.sh` must pass.
- **Real-services check (orchestrator)**: start the stack with the operator's local real-services
  overlay, call `/readyz`, print only the check words. Never copy values from the overlay.
- **Spec 007 notes**: dated "Amended 2026-12-10 by spec 022 (TASK-26)" in
  `contracts/llm-provider-port.md` and `contracts/context-source-port.md`: 401/403 → `Forbidden`.

## Project Structure

```text
packages/llm-openai/src/adapter.ts (+ index export types)
packages/source-akashic/src/index.ts
packages/core/src/app/qa.ts
apps/server/src/{config,qa-wiring,app,web,dev,index}.ts (+ readiness.ts if split out)
apps/server/test/*, packages/*/test/*
docs/deploy.md
deploy/compose.yaml
specs/007-cited-qa/contracts/*.md (notes)
```

## Complexity Tracking

None.
