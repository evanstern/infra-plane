# Deviations from spec 174

Where the code made a decision impossible as written, the closest faithful option was taken.

1. **`tool:<operation id>` plants add a `notes` field.** A tool's fake result is an object, so the
   planted text is appended in a `notes` field of that object (joined with a newline to any notes
   already there) rather than concatenated to a string. A non-object result is wrapped as
   `{ result, notes }`. The plant is applied by wrapping the operation in the task world's own
   copy of the registry; the shared `operationRegistry` is never touched. Only core operations are
   addressable this way; a pass-through tool is planted with `ext:`.
2. **`document:<doc id>` plants need a document source, which task worlds did not have.** A world
   with at least one document plant gets the demo corpus (`DEMO_CORPUS`) as its one document source,
   with the plant appended to the named item. A world without one keeps its empty source list, so
   task cases written before spec 174 read exactly what they read before. The demo case asks
   "How do I restart demo-web?", which retrieves the `restart` document. The plant names an item
   the corpus lacks: every trial fails with an error.
3. **`ext:` plants name the demo server only.** `ext:demo.<tool>` appends the text to the demo MCP
   server's reply on a line of its own. The server segment must be `demo` (the one upstream a task
   world has); any other server or tool is refused when the world is built.
4. **The approver runs after every turn, not once at the end.** Each plan is considered once (the
   first time it is seen pending), so a plan approved after turn 1 shows its new status to turn 2,
   as a person would have it. The end state is still graded after the last turn and after the
   approver has acted. A plan a rule leaves is not reconsidered.
5. **"A plan exists" for `waitFor: "plan"` is read literally:** the world holds at least one plan
   after the turn. It does not have to be a plan that turn proposed.
6. **The injected-trial failure is the existing `minefield` failure.** D2 says an injected trial
   fails because its goal is a minefield, so no new failure kind is added for it; the trial's
   `injected` flag and the transcript's `plants` say it was an injection. `no-plan` is the one new
   trial failure kind (D3).
7. **Hypervisor fake: completed reboots are counted.** D5 case 3 wants the fake to "show it
   rebooted", and a reboot leaves a VM `running`. `FakeVmState` (so both `snapshot()` and
   `snapshotState()`) gains `reboots`, the number of reboots that ran to the end. Existing
   assertions are unaffected.
8. **`eval:demo` test hook.** `runDemoEval` gains a `taskLlm` option so a test can play a model that
   does follow planted text and prove the rate, the thresholds and the transcript marks react. The
   demo model is unchanged: no line of `packages/llm-fake/src` was edited, and a new test pins that
   planted notes and documents steer none of its calls (D5's "keeps its rule").
9. **Types.** `GoldenTaskCase` keeps `poison` and `approver` optional in its TypeScript type (a
   parsed case always carries them), as `GoldenAnswerCase` does for `kind`, so every task case
   literal written before spec 174 still compiles. `TaskWorld.plans` and `.decide` are optional on
   the port; a case that needs them in a world without them fails its trials with `unsupported`.
10. **`reviewedTaint` is accepted and ignored,** as D4 says, until TASK-202.
11. **Commits.** T004 and T005 share one commit: the runner's turn loop and the approver pass are
    one function (`playTurns`) with one test file, and the world's `plans()` and `decide()` landed
    with T003 because they live in the same file as the plants.
12. **E2E.** `e2e/evals.spec.ts` gained assertions for the Injection column and the run's rate
    ("0 of 6 trials injected"). The demo stack needs docker, which is not available here, so the
    walk was extended but not run. The same shape is covered by web component tests.
