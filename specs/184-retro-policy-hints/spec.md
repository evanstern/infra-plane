# Feature Specification: Retrospective — policy-hint miner

**Spec:** 184 · **Card:** TASK-213 · **Created:** 2026-12-17 · **Status:** Ready

**Input:** spec 177 (retrospective runner and miner interface), specs 182 and 183 (built first on
the same files), ADR-0133 (Cedar decides each tool call; every decision records its policy ids;
log-only mode gives `authz.would_deny`), ADR-0100 (Cedar), ADR-0130 (Approve and run), TASK-78
(agent autonomy for reversible plans, not built). The miner interface must not change except to add
a `ProposalAction` kind.

## Outcome

The weekly retrospective suggests policy changes from evidence, and never applies them. Two kinds:
a request denied again and again (a missing permit), and a reversible plan approved unchanged every
time (a candidate for agent autonomy). Each hint shows the decisions it came from and a Cedar
snippet the operator may copy into their own policy.

## Decisions

- **D1. Miner** `miners/policy-hints.ts`, id `policy-hints`, enabled via `IP_RETRO_MINERS`.
- **D2. Repeated denials.** Audit rows with `authz.decision = deny` (and `authz.would_deny` from
  log-only policies) grouped by (principal type and id, action, resource type, and the resource id
  or its parent group when many ids share one). A group with at least `IP_RETRO_HINT_DENY_MIN`
  (default 5) denials across at least 2 days becomes a finding "Missing permit?". Facts: principal,
  action, resource (or group), count, days, the policy ids that denied (from the recorded
  decision), whether any was log-only. A denial whose deciding policy is a `forbid` is reported as
  "blocked by forbid <id>" and never suggests a permit that would be overridden.
- **D3. Unchanged approvals.** Plans of a reversible class (effect class not destructive, ADR-0130)
  with the same action and target kind that were approved without edits and applied successfully at
  least `IP_RETRO_HINT_APPROVE_MIN` (default 10) times with no rejections in the window become a
  finding "Candidate for agent autonomy (TASK-78)". Facts: action, target kind, count, approvers,
  median approval delay. Only a suggestion: agent autonomy does not exist yet; the hint links
  TASK-78's docs note.
- **D4. Action.** New `ProposalAction` kind `policy-hint`: `{ hint: "missing-permit" |
  "autonomy-candidate", cedar: string, explanation: string }`. The Cedar snippet is built by code
  from the facts (a `permit` with principal/action/resource constraints for D2; a commented-out
  example for D3) and is validated against the generated schema before filing (an invalid snippet
  is dropped with the finding kept as text only). Accepting does NOT write any policy: it marks the
  hint "noted", records who noted it, and opens the policy help page with the snippet shown for
  copying (`/settings?open=policy` if a policy editor exists, else the help note). Dismiss as usual.
  There is no code path from a hint to a policy write; a test asserts the policy store is untouched
  after accepting.
- **D5. Evidence.** Each hint cites the decision audit rows (`{seq, hash}`), max 20, newest first.
- **D6. Taint and docs.** Taint as spec 177 D5. Docs: `docs/retrospective/policy-hints.md`;
  retrospective docs page and help note list the miner; `docs/help/write-a-policy.md` mentions
  hints.

## Success criteria

- **SC1.** Over a seeded window, 5 denials of the same request across 2 days give one
  missing-permit hint citing those decisions with a schema-valid snippet; a forbid-denied group says
  so; 10 unchanged approvals give an autonomy-candidate hint. (AC #1)
- **SC2.** Accepting a hint changes no policy (asserted) and only records "noted"; the snippet is
  shown for the operator to copy. (AC #2)
