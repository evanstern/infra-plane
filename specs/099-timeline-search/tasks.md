# Tasks: Timeline search and readable rows

- [x] T001 Action label + main parameter table; audit summaries (D1); tests for each plan action
- [x] T002 `params` on timeline events from plan and operation audit entries, redacted (D2)
- [x] T003 `q` in the service with the 2,000-event scan cap, `searchedTo`, cursor; API and contracts (D3); tests
- [x] T004 `list_timeline` `q`, entity refusal hint, Timeline profile text (D4); MCP goldens if they change; test with the fake LLM that a snapshot name is found
- [x] T005 Actor `name` from identity claims on new audit entries; agent key label; row display (D5); tests
- [x] T006 Web: search field, URL `q`, searched-back note, Search further (D6); unit tests
- [x] T007 e2e: create a named snapshot plan in the demo, find it by name on the Timeline; rows name the action; screens 1440 and 390 light and dark; `pnpm check`
