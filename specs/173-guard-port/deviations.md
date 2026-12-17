# Deviations from spec 173

Where the code made a decision of the spec impossible or unclear as written, the closest faithful
option was taken and is recorded here.

1. **Abstain reasons for a held turn (D5).** "The turn stops with ..." is mapped onto the existing
   abstain path. Two reasons were added to `ABSTAIN_REASONS`: `guard-held-message` and
   `guard-held-answer`. The abstain event and view carry optional `guardReasons`, and the stream
   gains a `data-guard` part (the turn's taint). The web turn reads both.
2. **The output screen runs after the stream (D5).** The answer is screened once the citation
   check has passed, so its sentences are already visible. A block retracts them (the abstain
   carries `retract: true`), the same way a late "all citations failed" does.
3. **Plan proposals are not screened (D5, D7).** A `plan_change` result is the system's own text.
   The plan's taint is stamped when it is proposed and restamped at the end of the turn by a new
   `Gate.taintPlan(id, taint)`, which only raises. A flag in the output stage therefore taints a
   plan proposed earlier in the same turn.
4. **`GuardDecisionValue` (D1).** The contracts type for `pass | flag | block` is named
   `GuardDecisionValue` because core already exports a `GuardDecision` (the authorization
   enforcement result).
5. **Gateway role has no llm-judge (D2, D6).** A standalone gateway has no model service, so the
   adapter is left out of the gateway's chain. The chain the chat uses keeps it.
6. **The memory stage is wired into capture `submit` (D5).** Not `draft`: a draft is the
   operator's own text until they submit it. A block refuses the submit (`bad-input`); a flag adds
   a note to the confirmation.
7. **A pass keeps its reasons (D4).** When an open stage swallows an adapter fault the verdict is
   `pass` and still carries the `guard-unavailable` reason, so the audit row shows the guard was
   down. A closed stage turns the same fault into a `flag`.
8. **Extra configuration keys (D3).** `IP_GUARD_KNOWN_HOSTS`, `IP_GUARD_CLASSIFIER_URL`,
   `IP_GUARD_CLASSIFIER_LABELS`, `IP_GUARD_CLASSIFIER_FLAG_AT`, `IP_GUARD_CLASSIFIER_BLOCK_AT`,
   `IP_GUARD_TIMEOUT_MS`, `IP_GUARD_MAX_CHARS` and `IP_GUARD_RULES_FILE`: the adapters need them,
   and the spec's list named only `IP_GUARD` and the fail modes.
9. **Audit field only when a guard is configured (D7).** Rows gain `guard` only in a turn with the
   guard on, and the field is hashed into the chain only when present, so a deployment without the
   guard writes and verifies exactly the rows it did before (SC5).
10. **`ToolStepView.guard` and `ExtCallOutcome.guard` (D6, D7).** Optional notes added to carry the
    "Flagged" mark to the tool part and the gateway's verdict through an ext call.
11. **Core re-exports the guard types (D1).** Adapter packages may import only `@infra-plane/core`
    (boundary rule), so core re-exports `GuardRequest`, `GuardVerdict` and the rest.
12. **Tainted-plan refusal code (D8).** A new error code `plan.taint-not-reviewed` (422). The gate
    refuses an approval of a tainted plan on any path unless the request carries `reviewedTaint`
    and is not `via: chat` or `via: runbook-run`. Runbook plans come from the run service outside
    a model turn, so they are not tainted; the runbook page still never approves a tainted plan
    and leaves it for the plan page. Rejecting a flagged plan from chat stays allowed.
13. **Eval fake row (D9).** The fake reads only its marker, so the eval appends the flag marker to
    every hostile sample for the fake's row. That row checks the plumbing, not detection. The
    thresholds file gates the heuristic, the fake and their chain on point rates; the Wilson
    intervals are reported with them.
14. **Block rate is over hostile samples (D9).** The share of injection and hidden-text samples
    that were blocked. False blocks of benign samples count in the false-flag rate.
15. **Settings run (D9).** The Settings row also has a "Run" button, with `GET /api/guard` and
    `POST /api/guard/eval`, and the newest report is stored as one `guard-eval` record. The spec
    asked for a row showing the latest run; the button is how a deployment gets one.
16. **Adapter docs live in `docs/guard/` (D10).** One page each; the layer page is
    `docs/architecture/layers/model-access.md`.
17. **Not run here: e2e.** The browser walks cannot run in this container. Page shapes changed
    only by additions (a "Guard" row in Settings > Answer quality, and elements that appear only
    with a tainted plan or turn), and the existing walks match by exact names that did not change.
    Server and web tests cover SC3 instead (spec allows this: "else server and web tests").
