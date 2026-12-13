# Feature spec: Local-model mode and a model for each role

**Task:** TASK-76 · **Spec:** 122 · **ADR:** 0110 · **Wave:** 5, lane A · **Created:** 2026-12-13
**Status:** built on the recommended answers to three decision cards (2026-12-13, W5-OC-1). ADR-0110
stays Proposed until Evan answers; a different pick amends this spec before the PR merges.

Recommended answers used here:
- Q1: one OpenAI-compatible adapter, with documented presets and a capability probe.
- Q2: "local only" locks the models, and Settings shows which features send data off the LAN.
- Q3: each role picks its model. The judge is checked by eval and warned, not blocked.

## Why

Card outcome: a privacy-sensitive deployment runs with local models only. It also lets each
feature pick its model (J5). Open question from the card: the minimum quality of the level-3 judge.
Today there is one endpoint (`IP_LLM_URL`) with two model names: answer, and judge.

## What changes

### D1. ADR-0110: model providers and roles (extends ADR-0006)

- **Providers.** A deployment declares one or more providers. Each one has a `name`, an
  `adapter` (`openai-compatible` now; `fake` in the demo), a `url`, an optional key by secret
  reference (`keyEnv` or `keyFile`, never the value), a `toolCalling` setting (`auto`, `on` or
  `off`), and optional `timeoutMs`.
- **Roles.** These map a role to `{ provider, model }`:
  - `answer`;
  - `judge`;
  - `tools` (the tool-loop rounds);
  - `draft` (knowledge capture drafts, postmortem and log drafts, report and update summaries).

  A role left unset falls back to `answer`. `judge` falls back to `answer`, as today.
- **The port.** `CompletionRequest.purpose` widens to `"answer" | "judge" | "tools" | "draft"`.
  The call sites listed in plan.md pass their real role. A router LLM port in core picks the
  provider and model for each role. Adapters stay one per provider.
- **Presets.** The `openai-compatible` adapter has documented presets: Ollama (`/v1`),
  llama.cpp server, vLLM, LM Studio, LiteLLM and 9router-style gateways. A preset is
  documentation and a default `url` shape, not code per server.
- **Capability probe.** For `toolCalling: auto`, the server makes one small tool-call request per
  provider and model at start and when a role changes. The result is cached and shown. A model
  without tool calling answers by retrieve-then-answer, and the panel's context bar says tools are
  not available (SPEC 11.14, already built for the flag).

### D2. Configuration, in the app and by config (Evan's rules)

- **The file.** `IP_LLM_FILE` (YAML or JSON) holds providers, roles and `localOnly`. It is a realm
  section (lane B's manifest, `packages/contracts/src/realm.ts`, with a schema regeneration). It
  is schema-checked at start, and its errors name `docs/models.md`.
- **The old variables.** `IP_LLM_KIND`, `URL`, `API_KEY`, `MODEL`, `JUDGE_MODEL` and
  `TOOL_CALLING` keep working. They mean one provider named `default`, with the answer and judge
  roles. Setting both the variables and the file is a start-up error.
- **Records in the app.** Providers and roles kept in the app are layered over the file, as host
  access does it (spec 064). A record overrides the file entry with the same name, and the
  effective set is rebuilt with no restart. Keys are by secret reference only.
- **Operations.**
  - `model_list` is a read. It returns providers, roles, the probe results, `localOnly`, and the
    off-LAN report (D3).
  - `model_provider_set`, `model_provider_remove` and `model_role_set` are record operations. They
    are operator-only, with a preview, an inverse and a version check.
  - Cedar maps them to `settings.manage`.
- **Settings > Models.** This section shows:
  - providers, with probe status and a Test button (a short completion);
  - roles, as a table of role, provider, model, tool calling and judge check;
  - the `localOnly` switch;
  - the off-LAN report.

### D3. Local-only mode

- When `localOnly: true`, every provider URL must point to a private address:
  - loopback;
  - RFC 1918;
  - IPv6 ULA or link-local;
  - CGNAT `100.64.0.0/10`, which covers tailnet addresses;
  - a host name that resolves only to those.

  The check runs at start (a start-up error), when a record is saved (refused, naming the
  address), and at call time. At call time a provider that resolves to a public address is
  refused, and the answer says "model unavailable: not a local address". DNS is resolved by the
  server; a name that cannot be resolved counts as not local.
- **The off-LAN report.** This is shown whether or not `localOnly` is on. It lists every
  configured integration whose endpoint is not a private address, such as a model provider,
  GitHub, Tailscale API, RDAP or registries, with what it sends. It is informational only and
  refuses nothing.

### D4. The judge's quality bar

- **The judge check.** Settings > Answer quality (spec 068) gains a judge check. It runs the judge
  role over the built-in judge calibration cases: claim and excerpt pairs with known verdicts,
  shipped with the evals, with no site data. It reports agreement.
- **The bar.** `IP_JUDGE_MIN_AGREEMENT` (or `judgeMinAgreement` in the file) defaults to 0.9.
  Below the bar, Settings and the role table warn "judge below the quality bar (x%)". Nothing is
  blocked.
- **Last result.** The last result is stored with its time and model. A role change marks it
  stale.

### D5. Docs and help

- `docs/models.md`, the adapter page, covers:
  - each preset, with a copy-paste file example;
  - how to verify (Settings > Models > Test, then the judge check);
  - local-only rules;
  - the migration from the old variables.
- `docs/deploy.md` rows.
- Help wiki:
  - a `page` note for the Settings Models section, or an extension of the settings note;
  - a `task` note "use-local-models";
  - an `INDEX` entry.

## Acceptance (revised from the placeholder card)

1. A deployment can run every model role on local providers, with `localOnly` refusing any
   provider that is not on a private address.
2. Each role (answer, judge, tools, draft) can use its own provider and model, set in the app and
   by config.
3. A model without tool calling is detected and the assistant falls back to retrieve-then-answer
   with the panel saying tools are not available.
4. The judge's agreement on the calibration cases is measured and shown, with a warning below the
   configured bar.
5. Settings lists which configured integrations send data off the LAN.
