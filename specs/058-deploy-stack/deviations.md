# Deviations: Deploy a stack (spec 058)

## Phases 1 to 3 (T001 to T008)

- **D1. Commit trailer.** The dispatch named `Claude Opus 5.5`; the session's attribution rule names
  the model that ran, `Claude Sonnet 5.5`, so the commits carry that.
- **D2. Preview ownership.** `DeployRunnerPort.preview` throws `Unsupported` for `compose-diff`
  (the core makes it, R1). A runner still lists it in `describe().previews` (the compose runner
  offers nothing else). The plan shows compose-diff when the runner lists it or when the source can
  serve the revisions; a failure shows only when the runner listed it.
- **D3. `commandLine(req)` on the port.** Added for the plan's raw change ("the exact runner
  command, secrets elided"). It is stored on the stack step's params (`command`) and served as
  `rawChange.command`. Never run as a shell string.
- **D4. Desired-state methods.** `revision(ref)` and `files(ref, revision)` take a `StackRef`
  (`{host, stack}`). A source that holds no files (catalog) throws `Unsupported`. A stack's files
  are the matched compose file(s) only: no env files, because they hold secret values. The iac-dir
  adapter reads `.git/HEAD`, the ref and `packed-refs` for the commit (a `.git` directory only) and
  runs `git cat-file` and `git show` as argument vectors; the revision must be hex. A non-git root
  hashes the files and serves no history.
- **D5. Error codes.** Three appended: `deploy.no_runner` (409), `deploy.up_to_date` (409),
  `deploy.bad_entity` (400, for T009's `?stack=` parse). The secrets test that asserted
  `secrets.bad_entity` is last now asserts its position relative to them.
- **D6. Plan request shape.** `plan_change` gained a top-level `stack` (with `host`); the revision
  rides `params.revision` (optional for a deploy, required for a rollback).
- **D7. Record type and Timeline kinds.** Record type `deploy` (conditional write required at
  start-up) and Timeline kinds `deploy.started`, `deploy.succeeded`, `deploy.failed`. Events carry
  `actor: system` (the record keeps only the approver's display name, in the summary).
- **D8. Redaction details.** Env values shorter than 4 characters are not redacted (a one character
  value would shred output). `PATH` is always passed to a child and is not redacted. Compose diffs
  also lose the literal value of secret-named assignments (`*_PASSWORD: value`).
- **D9. Agents cannot apply a stack plan.** Stricter than the other families: the gate refuses
  `applyChange` for a stack plan from any actor but an operator (`not-operator`). An agent still
  plans through `plan_change`; no new operator-only operation was needed (`list_deploys` is a read).
- **D10. Deploy record has no message field.** The finish message lives on the plan step and
  outcome message; the record keeps the last 20 events as the data model says.
- **D11. Inbox order.** `deploy.failed` sits after `drill.leftover` in `INBOX_KINDS` (both Cannot
  wait), so `secret.rotation-overdue` stays last.
- **D12. Deadlines.** The core gives a runner `now + stepDeadlineMs` (default 15 min); an exec
  runner applies the smaller of that and its own `deadlineSec`.
- **D13. Streaming cadence.** The stack family writes the task log and the deploy record at most
  every 150 ms (the first event at once); the log is complete after the last flush.
- **D14. Goldens.** The seven MCP tool-list goldens change only in `plan_change` (description,
  `stack` property, two enum values). `list_deploys` appears in none yet: no server harness
  configures deploys until T009.
- **D15. Ansible events.** The runner reads ansible's default output lines and ansible-runner style
  JSON event lines (`{event, event_data, stdout}`); the callback is selected with `stdoutCallback`.
- **D16. Config validation.** The exec runners check their own settings (placeholders, required
  keys, redact patterns) and throw `PortError Invalid` naming the key and `docs/deploy-runners.md`;
  the zod parse of `IP_DEPLOY_FILE` is T009.
- **D17. ADR.** ADR-0060 records the port and the family.

## Phase 4 (T009)

- **D18. Response of `GET /api/deploys`.** Beyond `deploys`, the body carries `runner` (id, kind,
  previews, or null), `declaredRevision` and `history` (whether the source can serve an old
  revision), so the stack page can offer Deploy only where a runner serves the stack, say which
  config key would enable it, and disable a rollback with the reason. The deploy service gained
  `info(host, stack)` for it (it needs the runners and the declared sources, so
  `createDeployService` takes both as optional options). `list_deploys` still answers `deploys`
  only.
- **D19. `POST /api/plans` takes `stack`.** The route passed `host` and `workloadId` to the gate
  but not `stack`, so a stack plan could not be made over HTTP; it does now, and its audit entry
  carries the stack.
- **D20. Deploy file.** `tokenEnv` takes one variable name or a list (the exec runners take a
  list); a named variable must be set, like the Vaultwarden token. Keys a runner kind does not use
  are errors. A deploy file needs a desired-state source (declared files and revisions come from
  it). `IP_DEPLOY=fake` does not, so tests can run it alone. Runner settings the config schema
  cannot see (a template in a runner's own key) are checked when the runner is built at start-up
  (D16).
- **D21. Demo.** `IP_DEPLOY=fake` builds two fake runners: `demo-runner` serves `*/shop` and
  `demo-failing-runner` serves `*/proxy` and fails after its first event, so quickstart 5 needs no
  control port. The demo desired-state fake gained two revisions of the proxy. At start-up (index
  and dev server) one earlier succeeded deploy of each stack's first revision is recorded when the
  stack has none, so the first deploy shows a revision pair and the history has an earlier entry to
  roll back to.
- **D22. Goldens.** No existing harness configures deploys, so none of the seven existing tool-list
  goldens changed; a new `mcp-tools-list.deploys.golden.json` (the default list plus
  `list_deploys`) is checked by `deploy-api.test.ts`.

## Phase 5 (T010, T011)

- **D23. Outcome pill.** A deploy's outcome (`running`, `succeeded`, `failed`) wears the existing
  `Step` family, which already holds those three states, so the state table, the token check and
  the gallery count (81) did not change.
- **D24. Where the pieces sit.** The Deploy button is in the stack header (`StackDeployAction`); the
  "No deploy runner serves this stack" line (which names `IP_DEPLOY_FILE` and
  `docs/deploy-runners.md`) shows on the stack's Overview and in the Deploys section of the Changes
  tab, only when the deploy read succeeded and no runner serves the stack. When the declared
  revision already runs, the header shows "Deploy: up to date" in place of the button (the same
  words follow a `deploy.up_to_date` refusal). Rollback is offered on every successful deploy that
  is not the current one, and shown disabled with the reason when the source keeps no history.
- **D25. Previews in chat.** The assistant's full plan block (spec 040) also carries `previews`
  (`PlanPayload` full variant gained an optional `previews`), so "Deploy shop" in chat shows the
  same diffs as the plan page. The preview texts are the redacted ones stored on the plan.
- **D26. Stack plan wording.** The plan page's drift notice names the stack for a stack plan, and the
  fingerprint note says "stack" for the images fingerprint.
- **D27. The deploy.failed body.** It reads `GET /api/deploys` for the stack and shows the latest
  record's revision pair, runner, last events and the last revision that deployed successfully, with
  a link to the Changes tab; it adds no endpoint.

## Phase 6 (T012, T013)

- **D28. Demo revision ids.** The demo declared revisions are `shop-rev-N` and `proxy-rev-N`
  (were `demo-shop-rev-N`); the 12-character short form of the old ids collided between revisions.
- **D29. E2E run.** No Docker daemon here, so `e2e/deploy.spec.ts` ran against the dev server
  (`IP_DEV_STORE=memory`, demo fakes including `IP_DEPLOY=fake`) on an alternate port with a fake
  OIDC issuer. The walk is serial and needs a fresh server (the failing deploy and the rollback
  leave records). Alongside it, 75 other specs passed; five failed for reasons outside this task:
  the gallery specs on a dev-server HMR websocket error, the runtime logs spec on a control-URL
  fetch, and the timeline filter spec on the `window` address parameter under dev hydration.
- **D30. Docs.** `docs/deploy-runners.md` documents `ansible`, `compose`, `script` and `fake`;
  `docs/deploy.md` gains the two env rows and a section; the README gains a section and the
  `IP_DEPLOY=fake` export.
