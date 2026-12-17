# Deviations from the spec (TASK-213)

1. **Forbid detection needs no policy lookup.** A denial that records policy ids was decided by a
   forbid (Cedar's reason of a deny lists only the forbids that fired; an implicit deny has none),
   and the policy ids of an `authz.would_deny` row are log-only forbids. The miner reads this from the
   recorded ids alone and treats a group keyed by its deciding policy ids separately from implicit
   denials.
2. **Blocked-by-forbid findings use hint `missing-permit` with an empty `cedar`.** The two hint
   kinds in D4 have no third value, so the finding keeps `missing-permit` and says in its title and
   explanation that a forbid blocks it.
3. **`cedar` is an empty string when no snippet is offered** (invalid snippet, forbid-blocked, or no
   validator wired). The page then shows the explanation only.
4. **Snippet validation is injected.** `core` cannot import `authz-cedar`, so `MinerContext` and
   `RetroRunnerDeps` gain an optional `validatePolicy`; `authz-cedar` exports
   `validatePolicySnippet` (strict validation against the shipped plus generated schema, static
   policies only) and the server wiring passes it. Without it no snippet is filed. The schema-valid
   end-to-end test therefore lives in `packages/authz-cedar/test/policy-hints.test.ts`.
5. **Snippet builder landed with the miner (T002)** rather than T003, because the miner builds the
   action; T003 added the validator, the accept path, the web page and the tests for them.
6. **"Noted" is the existing accepted state.** No new state is added to the proposal record or the
   contract: a `policy-hint` in state `accepted` is shown as "Noted", `decidedBy` and `decidedAt` say
   who and when, and `resultId` is null. The retrospective accept audit row is written as for any
   accept.
7. **No policy editor and no help route exist in the web app**, so the page shows the snippet in a
   copyable block with the path of the help note (`docs/help/write-a-policy.md`) as text, and
   opens nothing.
8. **Autonomy example is a commented-out text** (D4) and is validated like any snippet (comment-only
   text is valid Cedar).
9. **Approvals are found through `approve` / `reject` audit rows** (the API route's tool names) and
   the plan and approval records: "unchanged" means the approval's `planVersion` is 1, the version a
   plan is created at. Destructive means the plan's flag or the risk table, as the gate reads it.
   Grouping by principal for denials uses the audit actor (`User` by operator subject, `AgentKey`
   by key id); group memberships are not in the audit row.
10. **Config ranges:** `IP_RETRO_HINT_DENY_MIN` and `IP_RETRO_HINT_APPROVE_MIN` accept 2 to 1000.
