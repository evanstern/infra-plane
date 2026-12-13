# Deviations: configured wikis (spec 121)

- **No store methods and no migration.** The plan asked for store-memory and store-postgres methods
  with a migration. Host access (spec 064) keeps its records in the generic `records` table by
  record type, and so do wikis: the new `wiki` record type needs only the type name, the start-up
  capability check and the server's routing list. Both stores are tested with it (the generic
  record tests of store-memory and store-postgres now include `wiki`).
- **`wiki_set` and `wiki_remove` are in no assist profile.** No Settings profile exists and the
  record operations of 064 are in none either, so the profile sets, tool-set counts of the base
  sets, `BASE_TOOL_IDS` and the MCP goldens are unchanged. The default agent set gains `wiki_list`
  (84 operations), but it is offered only when a wiki besides `app-docs` is configured, so a
  deployment without one keeps its tool list as it was.
- **No `resources.ts` change.** Cedar maps `/wikis` as a settings page in `authorize.ts`
  (`SETTINGS_ALL`, `settings.manage`). The wiki operations name no entity, so `resourceKeyOfInput`
  and `planResourceKey` do not apply.
- **No demo eval case.** The plan said "if cheap"; the scripted demo model does not call the
  docs tools for a second wiki, so a case would assert nothing real. The e2e walk and the
  `wikis-api` test cover the second wiki instead.
- **`wikisFileSchema` was not added to the contract.** The file is checked entry by entry in
  `apps/server/src/config.ts` so each problem names its entry and key; the entry schema is the
  contract's `wikiConfigEntrySchema`.
- **`putHostAccess` in `apps/web/app/lib/api.ts` sends POST to a PUT route.** Seen while copying the
  pattern; not changed here (out of scope). The wiki client sends PUT.
