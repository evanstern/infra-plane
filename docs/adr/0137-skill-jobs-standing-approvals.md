---

number: 0137
title: Scheduled skill jobs, and standing approvals that let a schedule apply narrow plans
date: 2026-12-17
status: Proposed
tags: [agents, scheduler, skills, policy, gate, approval]
---

# ADR-0137: Scheduled skill jobs, and standing approvals that let a schedule apply narrow plans

Amends ADR-0100 (the scheduler principal `system` "may plan, never approve") and the scheduler's
rule that a change never runs from a schedule (spec 047 D4), for the one path described here.
ADR-0009, ADR-0013, ADR-0130 and ADR-0133 otherwise stand. Builds on ADR-0008 ("scheduling belongs
to infra-plane") and ADR-0116 (a scheduled job may start an agent run).

## Context

Operators already write agent skills: a folder with a `SKILL.md` (the Agent Skills format) and
helper scripts, run by hand in an agent harness. A typical one is a download-processing skill: it
finds finished releases a media manager missed, checks each one against the media manager by title
and episode number, extracts it, moves the video into the library, recycles the debris and asks the
media manager to rescan. Most of the work is fixed code; the judgment is in the few cases where a
release's number and title disagree, and in picking between duplicates.

The operator wants such skills to run as scheduled jobs in infra-plane rather than by hand. Three
things are missing:

1. A schedule cannot hand a skill to an agent run. The job registry has no kind that starts a run
   (ADR-0116 left it open), and the agent-runtime port has no way to pass a skill.
2. The skill's writes (moving files on a storage host, calling a media manager) happen outside
   infra-plane. Under ADR-0009 they must become plans at infra-plane's tools.
3. A plan proposed by a schedule waits for an operator. For a job that runs every 15 minutes and
   whose common case is mechanical, that makes the job a queue of approvals. On the decision card
   of 2026-12-17 the operator chose "Auto-apply safe cases by policy" over "Propose, I approve" and
   "Run the skill as-is".

The operator already runs a working prototype outside infra-plane: a daily headless agent run
(Claude Code in print mode, no other settings or MCP servers loaded) whose **only** write path is
one narrow command. That command can import one release or ask the media manager to rescan, and
nothing else. Before any import it decides READY or HOLD in code, not in the model. It holds the
release unless the download automation is finished with it, the media manager shows no warning,
the release is not foreign-language, it is large enough to be real, and the resolver gives a
confident match to a missing item in an existing library folder. A release with no title in its
name may pass only when the media manager matched it, the show uses no scene numbering, and it
arrived within two days of airing. The run is preflighted (shares readable, trackers and storage
host reachable), so an unreadable folder never looks like "nothing to do". It starts with a dry
run. It recycles, deletes and blocklists nothing; leftovers and held releases are listed for the
operator, and only new ones notify. This ADR takes that shape into infra-plane: the narrow command
becomes plan actions, the code rule becomes computed evidence plus a standing approval, the dry
run becomes shadow mode, and the list becomes Needs you.

## Decision

1. **Skills are read from a skill source, pinned per run.** A skill is a folder holding `SKILL.md`
   and optional files, in a git repository (or a local folder for development) named in
   configuration. The skill source lists skills, reads a skill's files, and returns the commit it
   read. A run records the skill id, source and commit at start, as a runbook run records its
   document version (ADR-0074). Skills that hold site data stay in the operator's own repository;
   infra-plane never copies them into its own (ADR-0002).
2. **A job kind `agent.run` starts a run with a skill.** It is a `record`-class job (ADR-0116). A
   schedule of this kind names the skill, the runtime, the task text and its parameters, and the
   agent key the run uses. The job submits through `AgentRuntimePort.submit` with the skill
   attached and returns once the task is accepted; the run is followed as any other run.
3. **The runtime port gains an optional skill attachment.** `capabilities()` reports
   `skills: "native" | "inline" | "none"`. A `native` adapter installs the skill folder where its
   runtime loads skills; an `inline` adapter puts `SKILL.md` in the task's instructions and offers
   the other files as readable attachments; `none` refuses a skill job at schedule save. Hermes is
   `native`. A new adapter for Claude is added, `native`, because operators write their skills for Claude.
   It runs either Claude Code in print mode with an explicit tool allow-list and no user settings
   (as the prototype does) or the Claude Agent SDK; which one is configuration.
4. **A skill's estate writes become infra-plane tools.** A skill job runs with only infra-plane's
   MCP tools and the files of its skill. Its scripts may run in the runtime only where they read;
   anything that changes the estate is a plan action at infra-plane's gate. The first such actions
   are named in decision 8. A skill that needs a write with no action yet cannot be scheduled until
   one exists; it is not given credentials to do it itself.
5. **Standing approvals.** An operator may grant a schedule a standing approval: a Cedar policy
   whose principal is that schedule, whose action is a plan action's `approve`, and whose
   conditions read the plan's typed evidence. When a plan proposed by that schedule's run matches,
   the gate records the approval and applies it in the same order as "Approve and run" (ADR-0130):
   an approval entry, then an apply entry, each checked and audited as usual.
   - **Only actions that opt in.** A plan action declares `standingApprovable: true` and its
     evidence schema. An action that is destructive (ADR-0130) can never declare it.
   - **Evidence is computed, not claimed.** Conditions read only evidence fields that infra-plane's
     own adapter code computed while planning (for example a media manager's verdict, whether the
     target folder exists, whether sizes match), never text from the agent.
   - **Clean turns only.** A standing approval never matches when `context.taint` is `"tainted"`
     (ADR-0133).
   - **Shadow first.** A new standing approval starts in log-only mode (ADR-0133 decision 7): it
     records "would have approved" and the plan still waits for the operator. The operator promotes
     it to enforcing after looking at its record.
   - **Bounded.** Each grant has an expiry (90 days unless configured), a cap on plans applied per
     run, and is revocable in Settings. `IP_STANDING_APPROVALS=off` turns every grant off at once.
     Drift checks at apply are unchanged.
   - **Accountable.** The approval entry names the schedule as actor, the operator who granted it,
     and the policy id. The run page and the Inbox show "applied by standing approval", with Undo
     where the action has an inverse.
6. **Everything else still waits.** A plan that matches no standing approval pauses the run in
   `input-required` (ADR-0009) and lands in Needs you. A run never approves its own plans through
   any other path, and an agent key still cannot approve (ADR-0013).
7. **A run stays bounded and says why it did not run.** A skill job has a wall-clock limit and a
   plan cap set on its schedule, and a schedule does not start a run while its previous run is still
   working. A schedule may declare preflight reads (a folder is readable and not empty, a service
   answers, a host is reachable). If one fails, the run ends as "did not run" with the reason and
   notifies. It never reports "nothing to do" from a source it could not read. A run ends with a
   status, ok or problem, and its open items. Items land in Needs you keyed by their subject, and
   only items that were not open after the previous run notify.
8. **First ports and actions, for the first skill.** A media-manager port (`ArrPort`) with Sonarr
   and Radarr adapters and a fake. It reads the queue with each item's state, status messages,
   languages and when it was added. It resolves a release name to a series and episode, or to a
   movie, with a verdict and a score, and reads episode files and scene-numbering flags. It has one
   plan action, `arr.rescan`, which is standing-approvable. A library-import plan action,
   `library.import`, extracts a release into staging on the storage host and checks the size
   against the archive. It then moves the video into an existing library folder through a fixed
   script on that host (ADR-0042 posture: declared script, its own account, no free shell). It never
   creates a show or movie folder, never overwrites, never deletes and never recycles. Its evidence
   reproduces the operator's prototype rule as fields computed while planning:
   - `idle`: the download automation's queue and the age filter both say it is done.
   - `arrWarning`: any warning in the media manager's status messages, such as a scene-mapping or
     executable-file message.
   - `language`: languages, and a foreign-language tag found after the episode number or year.
   - `videoBytes`: the size of the video, without samples.
   - `verdict` and `score`: the resolver's result.
   - `missing`: the media manager says it has no file.
   - `folderExists`: the destination folder already exists.
   - `sizeCheck`: the extracted size matches the archive.
   - For a release whose name carries no title: `stuckSample`, `arrMatchedSame`,
     `sceneNumbering` and `daysAfterAiring`.

   The policy that admits a plan is written over these fields, and the prototype's rule is its first
   example. Recycling leftovers, removing or blocklisting a queue item, and importing loose files at
   a share root are not standing-approvable. They are listed in Needs you, as the prototype lists
   them.

## Consequences

- Skills written for an agent harness run on infra-plane's schedule, with every write planned,
  audited and either approved by a person or by a policy the person wrote.
- The rule "a schedule never runs a change" now has one exception, bounded by opt-in actions,
  computed evidence, shadow mode, expiry, caps, a kill switch and audit.
- Porting a skill means moving its writes behind plan actions. Its reads and its judgment stay in
  `SKILL.md`.
- Each new write a skill needs is a new plan action with its own evidence schema; that cost is
  intended.

## References

- ADR-0002, ADR-0008, ADR-0009, ADR-0013, ADR-0042, ADR-0074, ADR-0100, ADR-0116, ADR-0130,
  ADR-0133.
- Agent Skills in the Claude Agent SDK: https://code.claude.com/docs/en/agent-sdk/skills
- Hermes Agent skills: https://hermes-agent.nousresearch.com/docs/user-guide/features/skills
