# Deviations (spec 085)

- **D1 (T002): the strip counts searches only.** D5 reads the cells "from that half-hour's
  engine-call records" and defines failed/slow by search. A cell with only fetch or version calls
  reads "no calls": the strip answers whether the engine answers searches. The rows below the strip
  carry fetch and version calls.
- **D2 (T002): half-hours are UTC clock half-hours; the last cell holds now.** A cell is failed
  when it has searches and none answered; slow when the median of its answered searches is over the
  slow limit (deadline times the slow fraction).
- **D3 (T002): "counts from" is set only when the ring is full.** With fewer than 500 calls nothing
  was dropped, so earlier empty half-hours are real "no calls". Once the ring is full and its oldest
  call is inside the 24 hours, `countingFrom` is that call's time.
- **D4 (T004): four timeline kinds, one per transition**: `engine.unreachable`, `engine.recovered`,
  `engine.slow`, `engine.slow-cleared`. The timeline's filters are per kind, so each is a filter
  entry (labelled "Context engine ..."); there is no single "Context engines" entry. Events are
  replayed from the 8-day call ring, so a transition older than the ring is not shown.
- **D5 (T004): audit entries of engine reads are not events; `engine:<name>` plan targets map.**
  The audit source reads `target.entity` for an `engine:` key, so plans on engines (TASK-141) appear
  when they exist.
- **D6 (T006): the Inbox "body" is a one-sentence note.** The facts are the item's evidence rows;
  the registered body only states what the state means for answers.
- **D7 (T006): capabilities while unreachable come from the unchanged API row.** The wire still
  carries what `capabilities()` returned; the web shows "unknown" and "last known: <state>".
