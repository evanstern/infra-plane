# Plan: local-model mode

**Task:** TASK-76 · **Spec:** [spec.md](spec.md)

## Files

- `docs/adr/0110-model-providers-and-roles.md` (Proposed; extends ADR-0006), README row.
- **core:**
  - `ports/llm-provider.ts`: purpose widened;
  - `app/llm-router.ts` (new): role to provider and model, fallback, local-only call-time guard
    through an injected resolver;
  - the model config service, layering app records over the file (copy the spec 064 host-access
    and spec 121 wikis patterns: generic `records` table, live rebuild);
  - operations `model_list`, `model_provider_set`, `model_provider_remove` and `model_role_set`;
  - the judge check in the evals service (spec 068).
- **Call sites that pass the right role:**
  - `qa.ts` answer;
  - the tool phase uses `tools`;
  - `qa-judge.ts` judge;
  - `knowledge-draft.ts`, `incidents/service.ts`, `logs/draft.ts`, `reports/summarize.ts` and
    `image-updates/summaries.ts` use `draft`.
- **`packages/llm-openai`:**
  - the model name per request (from the router);
  - the probe method (one tiny tool call; `toolCalling` capability per model);
  - keep the existing tests.
- **`packages/llm-fake`:** follows the widened purpose; the demo fake answers the probe.
- **`apps/server`:**
  - config `IP_LLM_FILE`, `IP_JUDGE_MIN_AGREEMENT`, with old variables mapped to a `default`
    provider and the conflict error;
  - a realm section entry and schema regeneration
    (`UPDATE_REALM_SCHEMA=1 npx vitest run test/realm-docs.test.ts`, plus a row in the
    `docs/adopting.md` table);
  - wiring in both `index.ts` and `createApp`;
  - the address classifier (private ranges, DNS) as a small module with tests;
  - the off-LAN report reads the effective config of the other integrations (URLs only).
- **`apps/api`:** routes; Cedar (`SETTINGS_ALL`).
- **`apps/web`:** Settings > Models section; the judge check in Answer quality.
- **Demo:** two fake providers (`local-fake` on a loopback URL, `cloud-fake` on a public-looking
  documentation URL such as `https://llm.example.com/v1`, never called); roles split across them;
  e2e walk.
- **Docs:** `docs/models.md`, `docs/deploy.md`, help notes.

## Tests (first)

- **Router:** role fallback; each call site's role.
- **Local-only:** at start, on save and at call time, covering every private range and a public
  resolve.
- **Probe:** auto, on and off; caching; a role change triggers a re-probe.
- **Config:**
  - old variables equal a `default` provider (all existing config tests stay green);
  - both set is an error;
  - the file schema errors name `docs/models.md`.
- **Records:** layering and the inverse.
- **Judge check:** agreement maths; the warning below the bar; stale after a role change.
- **Web and e2e:**
  - Settings > Models shows providers, roles, local-only and the off-LAN report;
  - a tools-off model shows the panel state.
