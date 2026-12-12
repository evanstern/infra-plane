# Context engines: build cards

Task: TASK-135. Written 2026-12-12 against the decision record
[`docs/decisions/task-135-context-engines.md`](../../decisions/task-135-context-engines.md) and
the product design spec, [`SPEC.md` §7.4](../product/SPEC.md).

These are the cards to create on the board, in build order. They are not on the board yet: the
labels CE-1 to CE-9 stand until the board gives each an id. One card is one pull request. Each
card gets its own Spec Kit spec when its turn comes and takes its screens from §7.4.

## Order and slices

| Slice                         | Cards                  | Port change                                       |
| ----------------------------- | ---------------------- | ------------------------------------------------- |
| 1. Every engine, thin or rich | CE-1, CE-2, CE-3, CE-4 | None                                              |
| 2. The contract               | CE-5                   | The ADR that supersedes ADR-0015. No code         |
| 3. Managing engines           | CE-6, CE-7             | None                                              |
| 4. What a rich engine reports | CE-8                   | Uses CE-5's optional capabilities                 |
| 5. Coverage                   | CE-9                   | None. Waits for an operator answer (SPEC §17 Q13) |

Slice 1 needs nothing from an engine beyond the search and fetch it already answers. It replaces
Settings > Sources with a page that is useful for every engine. CE-5 has no dependency and can
be written beside slice 1; only CE-8 waits for it. All cards are milestone **m-2 Knowledge**, a
guess: every related card (TASK-49, TASK-52, TASK-53, TASK-80) is there.

A note on one id. The brief and report name the in-app configuration rule as TASK-113. On the
board that card was renumbered: it is **TASK-125** (done), and the rule is **ADR-0043**. TASK-113
on the board is a different card (the citation judge). The dependencies below use TASK-125.

## CE-1. Context engines in the Estate: tree group, list, and the engine page with its Overview

**Outcome.** The operator sees every context engine in the Estate. A tree group "Context
engines" sits under the realm beside the shares, `/estate/engines` lists each engine (adapter,
state, last search latency, version reporting, citations in 7 days, flags), and each engine has
an entity page whose Overview holds its facts, one line per other section, and the capabilities
table read from the adapter's `capabilities()`. An engine name on an answer's Sources line
links to its page, and an engine that was not searched is named with the reason. The Sources
section of Settings is replaced by one line that links to the list. The design-system
proposals the screens need (Engine and Capability families, tag, engine icon, stacking table)
go into the additions proposal first. The assist profiles `estate.engines` and `estate.engine`
ship with read-only suggestions.

**Acceptance criteria**

1. With Akashic and two `source-mcp` engines configured, the tree group and the list show three
   rows; two instances of one adapter show as two rows. With no engine configured the group is
   absent and the list says so.
2. The engine page's Overview shows the capabilities table with one row per capability the port
   defines today (search, fetch, versions), each from `capabilities()`, and no section that
   needs a capability the adapter does not report.
3. An engine name on an answer's Sources line opens `/estate/engines/:engine`; an engine that
   timed out or was not searched is named on the line with its reason.
4. The Settings page no longer lists sources and links to `/estate/engines`; no token and no
   secret value appears on any engine screen or in any response behind it.
5. At 390 px the list is stacked rows with labels and the page's tabs are the menu button.

**Depends on.** TASK-97 (shell, tree, entity frame; done), TASK-49 (`source-mcp`, Settings >
Sources; done). **Milestone.** m-2.

## CE-2. Try a search: one query against one engine

**Outcome.** At the top of an engine's Overview the operator types a query and sees what that
engine alone returns, in the engine's own order, with each hit's version and score and a way to
fetch its text. It answers "why did it not cite X" in one step. The query runs on a path that
skips the fan-out and fusion; it is not a port change, and nothing is recorded as an answer.
The same path gives the assistant a "search only this engine" tool on the engine's profile.

**Acceptance criteria**

1. A query on an engine's Overview calls only that engine's `search`, under its own deadline,
   and lists the hits with rank, title, id, version and the engine's score or rank.
2. Fetch on a hit shows the fetched text, cut to the same length and treated as quoted source
   text as in an answer; a "not found" reads as gone.
3. A timeout or a refused connection shows as such, with the time taken; for an unreachable
   engine the field is disabled and the card says when the engine last answered.
4. No conversation, answer or citation record is written. How the read is audited follows the
   operator's answer to SPEC §17 Q16.
5. The assistant on an engine page can run the same search through a tool, and its result is
   cited like any tool result.

**Depends on.** CE-1. Related: TASK-114 (the assistant has no way to search again with its own
query; this path is one). **Milestone.** m-2.

## CE-3. Retrieval tab: how answers use an engine, from infra-plane's own records

**Outcome.** Each engine page gains a Retrieval tab that says whether the engine earns its
place: the share of answers that cite it, citations per day, stale and gone citations,
timeouts, latency, the most cited documents, the evaluation results for golden cases that
expect it, and the questions it did not help with. Every number is counted from the per-answer
records, so the tab is the same for Akashic, a thin MCP engine and an engine that is
unreachable. No port change.

**Acceptance criteria**

1. The spec first checks that the per-answer record holds the engine of each citation and of
   each search that timed out or was skipped; anything missing is added to the record from this
   card on, and the tab says from when its figures count.
2. The stat row, the 14-day chart (with a text equivalent) and the most cited table match a
   count made directly on the store in a test with fixed answers.
3. "Where it did not help" lists questions with the reason (no hit, not in time, not searched)
   and links to the answer.
4. Evaluation shows TASK-52's results filtered to cases that expect this engine, or an empty
   state when there is none.
5. The tab renders for an engine that is unreachable, with no call made to the engine.

**Depends on.** CE-1, TASK-52 (answer-quality evals; done). **Milestone.** m-2.

## CE-4. Engine health: reachability, the unreachable inbox item, and the Changes tab

**Outcome.** An engine that stops answering is never silent. Its state turns unreachable from
the outcomes of the searches infra-plane already makes, one Inbox item opens, the tree row
takes the flag, and the engine page opens with a banner that says since when and why, with
"Test the connection". The Health tab shows 24 hours of reachability and the last search,
fetch and version calls. The Changes tab shows the timeline filtered to the engine, including
the moment it became unreachable. No port change.

**Acceptance criteria**

1. After the limit set in the spec (SPEC §17 Q14), an engine whose searches fail is shown
   unreachable in the list, the tree and its page, and exactly one inbox item of the new kind
   exists for it; the item closes itself when a search answers.
2. The banner and the item's evidence name the first failure, the count of failures in a row
   and the error, with no endpoint credentials in either.
3. The Health tab's strip and rows are built only from recorded search, fetch and version
   calls, and have a text equivalent.
4. While an engine is unreachable its capabilities show as unknown with the last known value,
   and Retrieval and Settings still render.
5. Engine state changes and engine plans appear on the Changes tab and on the Timeline.

**Depends on.** CE-1, TASK-98 (Inbox item registry; done), TASK-69 (timeline; done), TASK-66
(health view and Check family; done). **Milestone.** m-2.

## CE-5. ADR: optional capabilities on the context-source port, superseding ADR-0015

**Outcome.** One accepted ADR restates ADR-0015 in full and adds optional calls to the
context-source port, each reported through `capabilities()` so that an adapter without one
still works and the page leaves its section out: a corpus listing with freshness per
collection, a reload of one collection or all, engine-side stats, and a write of one approved
item. It says which are called only from a plan step, that reading an engine's metrics
endpoint is an adapter detail behind stats, and what `capabilities()` returns for an engine
that cannot be reached. ADR-0015's status becomes "Superseded by" the new number. The card
exists because a port contract is made binding; it carries no adapter code.

**Acceptance criteria**

1. A new ADR in `docs/adr/` in the README's format, accepted by the operator, with ADR-0015
   marked superseded and the index updated.
2. Every new call is optional, has a deadline, never throws for "unsupported", and has a
   stated `capabilities()` field; the three built calls are unchanged.
3. The ADR states that reload and write run only as plan steps (ADR-0009) and decides SPEC §17
   Q17 (whether capture goes through `write`).
4. The TypeScript contract file for the port is updated to match, with no adapter implementing
   the new calls yet and all existing tests passing.

**Depends on.** None. Informs CE-8. Related: TASK-53 (capture; done), TASK-4 (write-back
decision; done). **Milestone.** m-2.

## CE-6. Engine settings: values with their origin, edits as plans, switch off and remove

**Outcome.** The Settings tab shows every value of an engine, the endpoint URL included, with
where it comes from (file entry and key, environment variable, in app, default), and lets the
operator change one. An edit makes a plan that writes to an in-app layer over the file or the
environment and takes effect with no restart; the file is never rewritten, and "Reset to the
file" removes the in-app value. The token is shown and changed only as a secret reference
name. Remove switches an engine off in the in-app layer; an engine configured in the
environment can only be switched off. "Runs on" links an engine to the stack that runs it, and
that stack's Overview gains the "Serves knowledge" card. This changes spec 071 decision D8,
and the card's spec says so.

**Acceptance criteria**

1. Every effective value carries its origin; a value set in app wins over the file or the
   environment until it is reset, and the file on disk is byte-for-byte unchanged by any plan.
2. Changing the deadline or the results kept applies on the next search with no restart, and
   the applied plan shows on the engine's Changes tab.
3. No schema, record, plan, view, log line or audit entry holds a token value; the token row
   offers only a picker of reference names, and a reference whose secret is missing puts that
   engine in a named state and stops nothing else.
4. Remove on a file-configured engine and Switch off on Akashic each make a plan; after it is
   applied answers stop searching the engine, past citations of it read as gone, and Switch on
   restores it.
5. Whether these writes are plans or audited record operations follows the operator's answer
   to SPEC §17 Q15; the spec records it before any code.

**Depends on.** CE-1; TASK-125 and ADR-0043 (configuration layering, secrets by reference;
done; named TASK-113 in the brief); TASK-44 (secret names; done). **Milestone.** m-2.

## CE-7. Add engine: adapter form, test search, plan

**Outcome.** From the list the operator adds an engine without editing a file: pick an
adapter, fill the form drawn from that adapter's own schema, verify with a test search that
shows what answered and what the adapter reports, then make a plan. The plan writes the entry
to the in-app layer and reloads the sources with no restart. There is no field for a token:
the form offers a picker of secret reference names.

**Acceptance criteria**

1. The form's fields, limits and messages come from the adapter's schema, and match
   `docs/mcp-sources.md` for `source-mcp`; a name that is taken, built in or `new` is refused
   before the plan.
2. The test search runs on the server with the secret the reference names, reports search,
   fetch and the capabilities found, and saves nothing.
3. Applying the plan makes the engine appear in the list and be searched by the next question
   with no restart; the plan page shows the new entry as a diff over the file's entries.
4. The token never appears in the form, the plan, the audit log or anything the assistant can
   read; the assistant can fill the form and name a reference only.
5. A second instance of the Akashic adapter can be added through the same page.

**Depends on.** CE-6. **Milestone.** m-2.

## CE-8. Akashic corpus, freshness, reload and engine metrics

**Outcome.** The first adapter to report more than search and fetch. The Akashic adapter
fills the corpus, freshness, reload and stats capabilities CE-5 defines, and its engine page
gains the Corpus tab (repositories with parsers, indexed commit, sync state and entries; the
knowledge store; stored documents), a Sync flag when a repository is behind or failed, Resync
per repository and Reload all as plans, and the engine's own numbers on Health. An engine
whose adapter reports none of these shows no Corpus tab and no change. Adding or removing a
repository stays Akashic's own command-line action.

**Acceptance criteria**

1. With the Akashic adapter the Corpus tab lists what `list_repos` reports; with `source-mcp`
   there is no Corpus tab, and the Overview says the engine does not report its corpus.
2. A repository past its limit shows "behind" on its row, on the tab and as the engine's flag
   in the tree and list.
3. Resync and Reload all each make a plan whose step calls the port's reload; nothing reaches
   the engine before approval, and the result shows on Changes.
4. Engine metrics show on Health only when the adapter reports stats; a second Akashic
   instance with no metrics endpoint shows the "not reported" state.
5. A contract test runs every adapter against the new optional calls and passes for an adapter
   that reports none.

**Depends on.** CE-5 (the ADR), CE-1, CE-4 (Health tab). **Milestone.** m-2.

## CE-9. Documented by: which engine documents which service

**Outcome.** The coverage matrix's Documented column can be opened: its heading leads to
"Documented by", a section of the Hygiene report that lists services against engines with the
count of documents each engine holds about each service. It shows services with no document in
any engine and services documented only in an engine labelled personal. The service's Docs tab
names the engine of each document.

**Acceptance criteria**

1. The operator has answered SPEC §17 Q13 (how a document is tied to a service), and the
   spec records the answer before any code.
2. The Documented heading opens the Hygiene report at Documented by; each engine heading opens
   the engine page and each count opens the service's Docs tab filtered to that engine.
3. A service with no document in any engine shows the gap in words, and the matrix's
   Documented cell agrees with its row here.
4. An unreachable engine's column shows its last known counts, marked as last known.

**Depends on.** CE-1, TASK-46 (matrix and service pages; done), SPEC §17 Q6 and Q13. Related:
TASK-114. **Milestone.** m-2.

## Not carded

- **Captured for this engine** (the queue on the Changes tab and the count line on Overview).
  It waits for CE-5's answer on `write` and a check of what TASK-53 built. It becomes a card,
  or a part of TASK-53's follow-up, then.
- **A typed "serves knowledge" dependency.** CE-6 ships "Runs on" as a setting. The typed
  relation on both Dependencies tabs rides TASK-47 when the dependency map is done.
- **A Graph tab on an engine** (TASK-80). The tab set has room for it.
