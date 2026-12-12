# Deviations (spec 084)

- **D1 (T003): an inconclusive check does not replace a conclusive one.** D1 says to store "the
  newest check result per citation". A check that could not look (source unreachable, or no version
  support) is stored only when nothing is stored for the handle; it never overwrites a stale, fresh
  or gone result. Otherwise an engine going down would erase its stale and gone citations, the
  moment the tab matters most. An unchanged result is not rewritten, and nothing is stored while the
  answer's own level-3 judging is still running (the judge's final write would drop it).
- **D2 (T004): stale and gone are counted from checks, which happen on view.** Freshness is only
  checked when an operator opens an answer's citations. So the two figures count the citations
  checked so far, not every citation; the meta line says from when. No background check is added
  (out of scope: "no port change").
- **D3 (T004): "Where it did not help" lists unrouted answers only when unreachable.** D7 lists an
  answer where the engine was configured and not routed when it was unreachable at that time, and
  says that when it cannot be told the reason reads "not searched". An engine can also be unrouted
  for reasons that are not a failing (a personal engine the question did not opt into), so listing
  every unrouted answer would bury the list. An unrouted answer is listed only when the engine's
  state before it derives to `unreachable` from the calls still in the ring; the generic "not
  searched" reason is not used.
- **D4 (T004): abstained answers can be listed.** The list is answers in state `answered` or
  `abstained` that did not cite the engine, so an answer where every source timed out reads "not in
  time". Failed and model-unavailable answers are not listed.
- **D5 (T004): timeouts count answers of any state.** The share is over answered answers (spec 082
  D3), but "answers in which the engine was routed and timed out" counts every answer in the window
  with that fact, since an answer where it timed out and abstained is the clearest case.
- **D6 (T004): the evaluation card also reports defined-but-unrun cases.** The contract carries
  `expectedCases` (cases naming the engine in the configured sets) beside `cases` (those scored in
  the latest finished run), and `lastRunAt` is null when no run exists, so a defined case does not
  show the "add a mustCite entry" empty state.
- **D7 (T006): the eval docs are named, not linked.** The empty state names `IP_EVAL_SETS` and
  `docs/deploy.md`; the web app has no route to repository docs, so it links to Settings > Answer
  quality only. The chart is plain CSS bars (the app's only chart library draws lines from a chart
  payload) with the table under a disclosure.
