# Local models and a model for each role

infra-plane calls a language model for answers, for citation checks, for the assistant's tool
phase and for drafts. A deployment can run all of them on models it hosts itself, or give each
job its own model. The settings live in one file, `IP_LLM_FILE`, and Settings > Models layers
changes on top of it.

## Roles

| Role     | What it does                                                          | Unset means             |
| -------- | --------------------------------------------------------------------- | ----------------------- |
| `answer` | Writes the cited answers on the Ask page and in the assistant.        | No model.               |
| `judge`  | Checks each citation against its source (level 3).                    | The `answer` model.     |
| `tools`  | Chooses tools in the assistant's tool phase.                          | The `answer` model.     |
| `draft`  | Drafts for captures, incidents, logs, reports and image-update notes. | The `answer` model.     |
| `guard`  | Judges untrusted text for the guard's `llm-judge` adapter.            | `judge`, then `answer`. |

A small local model suits `draft`. The `judge` needs the most care: run the judge check (below)
before you trust a small model with it.

## The file

`IP_LLM_FILE` names a YAML or JSON file. It can also be a section of the realm manifest (the
`llm` section, see `docs/adopting.md`).

```yaml
providers:
  lan:
    url: http://192.0.2.10:11434/v1 # the API base; the adapter appends /chat/completions
    toolCalling: auto # auto, on or off
  gateway:
    url: https://llm.example.com/v1
    keyEnv: GATEWAY_API_KEY # the NAME of a variable, never the key
roles:
  answer: { provider: lan, model: llama3.1:8b }
  judge: { provider: gateway, model: strong-model }
  draft: { provider: lan, model: llama3.2:3b }
localOnly: false
judgeMinAgreement: 0.9
```

- A provider has `url` (required, an http or https API base), `adapter` (`openai-compatible`, the
  default, or `fake` for the demo), `keyEnv` or `keyFile` (at most one; a variable name or a file
  path, never the key), `toolCalling` (`auto`, `on`, `off`; default `auto`) and `timeoutMs`.
- A key is only ever named. The app never stores, shows or returns a key value. A named variable
  that is unset, or a key file that cannot be read, stops the server at start.
- A role has a `provider` that exists in the file and a `model`.
- `fake` providers are refused when `NODE_ENV=production`.

## Presets

All of these speak the OpenAI-compatible Chat Completions API. Use the API base, never the
`/chat/completions` path (the server refuses a URL that ends in it).

| Server                | URL                          | Notes                                                           |
| --------------------- | ---------------------------- | --------------------------------------------------------------- |
| Ollama                | `http://127.0.0.1:11434/v1`  | Model names as `ollama list` shows them, such as `llama3.1:8b`. |
| llama.cpp server      | `http://127.0.0.1:8080/v1`   | Started with `llama-server`; use `--jinja` for tool calls.      |
| vLLM                  | `http://127.0.0.1:8000/v1`   | Add `--enable-auto-tool-choice` for tool calls.                 |
| LM Studio             | `http://127.0.0.1:1234/v1`   | Start the local server in LM Studio.                            |
| LiteLLM proxy         | `http://127.0.0.1:4000/v1`   | Set `keyEnv` when the proxy has a master key.                   |
| 9router-style gateway | `https://llm.example.com/v1` | Any gateway that routes to many models; set `keyEnv`.           |

A copy-paste file for a single local Ollama:

```yaml
providers:
  ollama:
    url: http://127.0.0.1:11434/v1
roles:
  answer: { provider: ollama, model: llama3.1:8b }
  judge: { provider: ollama, model: llama3.1:8b }
  tools: { provider: ollama, model: llama3.1:8b }
  draft: { provider: ollama, model: llama3.2:3b }
localOnly: true
```

## Verify a setup

1. Open Settings > Models. The provider shows "On the local network" or "Off the local network",
   and why.
2. Choose "Test" on the provider. It runs a short completion and shows "Answered" or the failure.
3. Look at the `tools` role. With `toolCalling: auto`, one small tool-call request decides whether
   the model can use tools. A model that cannot is used by retrieve-then-answer, and the assistant
   panel says "Tools not available".
4. Under Answer quality, choose "Run judge check". It runs the judge role over the built-in claim
   and excerpt pairs (`evals/judge/calibration.json`, at least 40 supported and 40 unsupported)
   and shows two rates, each with a 95% interval: the true positive rate (unsupported claims it
   catches) and the true negative rate (supported claims it accepts). A reply that cannot be read
   is counted apart. Below a bar (`IP_JUDGE_MIN_TPR` and `IP_JUDGE_MIN_TNR`, each defaulting to
   `IP_JUDGE_MIN_AGREEMENT`, else the file's `judgeMinAgreement`, else 0.9) the app shows "Judge
   below the quality bar", names the rate, and still uses the model. A role change marks the
   result stale, and so does a result stored before the two rates existed.

## Local only

`localOnly: true`, or the "Local only" switch in Settings > Models, requires every model provider
to be on a private address: this machine (loopback), RFC 1918 ranges, link-local, a unique-local
IPv6 address, or the CGNAT range that tailnets use. A name is resolved and every address it gives
must be private; a name that does not resolve counts as not local. It is checked at start-up, when
you save, and on each call. A refused call answers "Model unavailable: not a local address."

Local only covers model calls only. Other integrations are not locked. Settings > Models lists
every configured integration that sends data off the local network, with what it sends, so you can
decide about each one.

## Settings in the app

Settings > Models shows the providers and roles. Changes are saved as app records over the file:
an entry the app has changed shows a mark ("app" or "file"), and "Use the file's entry" or "Use the
file's choice" drops the app's change. Each change is audited and has an Undo. The assistant and agents can read the models with `model_list`; the writes
(`model_provider_set`, `model_provider_remove`, `model_role_set`, `model_local_only_set`) are
operator only.

## Moving from the old variables

`IP_LLM_KIND`, `IP_LLM_URL`, `IP_LLM_API_KEY`, `IP_LLM_MODEL`, `IP_LLM_JUDGE_MODEL` and
`IP_LLM_TOOL_CALLING` keep working: together they are one provider named `default`, with the
`answer` role (and the `judge` role when `IP_LLM_JUDGE_MODEL` differs). To move, put that provider
in the file and unset the variables. Setting `IP_LLM_FILE` together with any of them stops the
server at start: "IP_LLM_FILE: cannot be set together with ...".

## Errors you can meet

| Message or code                                        | Meaning                                              |
| ------------------------------------------------------ | ---------------------------------------------------- |
| `IP_LLM_FILE: ... is not a provider in this file`      | A role names a provider the file does not declare.   |
| `providers.<name>.keyEnv: the variable ... is not set` | The key variable is missing at start.                |
| `providers.<name>.keyFile: ... cannot be read`         | The key file is missing or unreadable.               |
| `models.not_local` (409)                               | Local only is on and a provider is not private.      |
| `models.in_use` (409)                                  | A role still uses the provider you removed.          |
| `models.conflict` (409)                                | Someone else changed it; reload and try again.       |
| `models.unavailable` (409)                             | No model is configured, so there is nothing to test. |
| Model unavailable: not a local address.                | A call was refused by Local only.                    |
