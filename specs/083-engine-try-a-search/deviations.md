# Deviations (spec 083)

- **D1 (T001): `lastAnsweredAt` on the engine detail.** D4 says an unreachable engine's card gives
  "It last answered <time, ago>", but `GET /api/engines/:engine` carried only the last search
  (which, for an unreachable engine, is a failure). The detail gains `lastAnsweredAt`, the end
  time of the newest recorded search that answered, or null (the card then says "It has not
  answered since infra-plane started recording"). An additive field; it is within the 8-day ring
  window, so an older answer reads as none.
- **D2 (T001): the result carries the short `error` code.** D5 names `{ hits, ms, outcome }`. D4
  needs the decorator's code for "Failed after N ms: <short code>", so both results also carry
  `error` (a code or null). Never an error message.
- **D3 (T003): the operations need an engine to be offered.** D6 says the MCP endpoint exposes
  them "under the same tool-set rules as other read operations". They are in the default agent
  set with `requires: engines.configured`, so a server with no engine keeps its tools/list (and
  its goldens) unchanged.
- **D4 (T005): one table, restyled.** D7's "stacked with column labels" is one `<table>` whose
  rows become blocks below 700 px, not a table plus a second list as the engine list has; a hit
  keeps one Fetch button at any width.
