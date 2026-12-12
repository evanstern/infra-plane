# Feature spec: Entity-aware retrieval for assistant questions

**Task:** TASK-114 · **Spec:** 091 · **Created:** 2026-12-12 · **Status:** ready to build

## Why

Live testing found that a question naming one VM ("what do the notes say about <vm>, and what is it
doing now?") missed every note about that VM. `runQuery` in `packages/core/src/app/qa-query.ts` sends
the question word for word to each knowledge source. The source ranked notes by the question's
common words, and the top eight were notes of an unrelated project. A search for the VM name alone
returns eight notes about it. The answer then said that no other note names the VM: an uncited,
wrong sentence.

## What changes

### D1. Entity names found in the question get their own search

- `QaOptions` gains an optional `entityNames: () => Promise<readonly string[]>`: the names of things
  the estate knows (VM names, node names, host names, service and stack names). Core treats it as a
  plain list; it does not care where names come from.
- Before searching, the query path finds the known names that appear in the question:
  case-insensitive, whole-word (a name never matches inside a longer word), longest name first so
  `web-1` does not also count `web`, at most **3** names, names shorter than 3 characters ignored.
- Each source is searched with the question (as today) **and** once with each matched name, all in
  parallel, under the same per-source deadline. The rankings are fused with the existing reciprocal
  rank fusion, each search counted as its own ranking, then cut to `TOP_FETCH` as today.
- A hit found by several searches is fetched once. A failure or timeout of an entity search counts
  toward the source's `failed` / `timedOut` exactly as the question search does.
- No match, or no `entityNames`, means one search per source: behaviour unchanged.
- `entityNames` that throws, or does not resolve within the source deadline, is treated as no names.
  Its result is cached for 60 seconds (injected clock).

### D2. Server wiring

- `apps/server` passes `entityNames` built from what the app already reads: the inventory (VM names
  and node names), and the service catalog and stacks when those are configured. No new setting;
  the list follows whatever adapters the deployment configured (Evan's rule: no assumed vendor).

### D3. The answer never claims that no further notes exist

- A new numbered rule in `SYSTEM_PROMPT` (and so the tool prompt that extends it): never state that
  no other or no further notes, documents or sources exist about something; the sources supplied are
  a sample of a search, not everything. Say only what the supplied sources show.
- Golden case schema (`packages/contracts/src/evals.ts`) gains `mustNotContain`: phrases the answer
  text must not contain, case-insensitive, default `[]`. The eval runner fails a case whose answer
  contains one, and the case table shows which phrase.
- `evals/golden/demo.json` gains a case over the demo corpus: a question naming one demo entity with
  common words, `mustCite` a demo document about that entity, and `mustNotContain` phrases such as
  "no other note", "no further note", "no other document", "only note".

## Acceptance (from the card)

1. For a question that names an entity, notes that name the entity reach the sources of the answer.
2. A test reproduces the live case: a question with one entity name and common words, against a
   source that ranks by word match (an in-test source whose search counts shared words; noise
   documents share the common words, entity documents only the name).
3. An answer does not state that no further notes exist, and an answer-quality eval case covers it.

## Edge cases

- A name that is also a common word ("backup" as a service name) still matches; the cap of 3 and the
  fusion keep the question's own ranking in play.
- Names with regex characters (dots, plus) are matched literally.
- The same name listed twice is searched once.
- A conversation follow-up ("and what is it doing now?") that names no entity behaves as today.

## Out of scope (follow-ups)

- A tool the assistant calls to search the knowledge sources with its own query. Tool results are
  live chunks today (ADR-0050 provenance), so a search tool needs a documented-provenance path; it is
  carded separately.
- Query rewriting by the model.
