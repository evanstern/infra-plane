# Deviations (spec 082)

- **D1 (T003): retention is a ring, not a prune.** D2 says engine calls are kept 8 days, "pruned
  on write or by the existing retention mechanism". The record store has no delete and no
  retention mechanism for this type (`capacity-sample` and `image-update-check` say the same), so
  the calls live in a ring of 500 slots per engine, written over by compare-and-set, and every
  read keeps only the last 8 days. A very busy engine can push the 8-day window out of the ring
  (more than 500 calls in less than 8 days); the state needs only the last 10 searches and the
  7-day latency and citation reads degrade to "the last 500 calls" in that case.
- **D2 (T003): latency over answered searches.** D4 asks for the median and p95 "over 7 days"
  without saying which searches. They are over searches that answered: a failed search ends at
  its error or deadline, so counting it would report the deadline as the engine's latency. The
  state (D3) uses every search, as D3 says.
- **D3 (T003): the denominator of the share.** D5 counts "answers in the window". The share's
  denominator is the answers in state `answered`: an abstained, failed or unavailable answer
  cites nothing, so counting it would make the share depend on how often the model was down.
- **D4 (T004): no shared config error code.** D10 asks that config validation refuses an engine
  named `new` "with a shared error code". Config problems are free-text lines; there is no code
  mechanism. The contract exports `ENGINE_NAME_RESERVED` ("engine-name-reserved") and the refusal
  line names it, so TASK-142's Add engine form can use the same constant. Akashic's name is fixed
  (`akashic`), so only the MCP file needs the check.
- **D5 (T010): the engine profiles read no engine facts.** D14 says the `estate.engine` context
  is the engine's name, adapter, state and capabilities. An assist context is ids only (spec 042
  decision 5): the browser sends `{ engine: <name> }` and the server reads the facts through an
  operation. No operation reads an engine yet and this card adds none, so the profile's context
  read is empty and its preamble tells the model what the page shows. A `get_engine` operation
  would fill it; it is not in TASK-136's scope.
- **D6 (T008): "Not searched" is for engines only.** D12 names an engine that timed out or failed
  under "Not searched" with a reason. A built-in source that does the same keeps its two lines
  ("Did not respond in time", "Could not be reached"), as D12 says, and the reasons for engines
  are "did not answer in time" and "failed".
- **D7 (T009): the Settings line is a card.** D8 asks for one line; it is drawn as a card with a
  heading so it sits with the other Settings sections, and the line and its link are inside.
