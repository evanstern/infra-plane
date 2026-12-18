# J. Settings

Configuration the owner can change from the app, layered over the deployment's files. Five tabs:
General, Access, Sources, Assistant, Alerts and audit. Each section is one line that opens in
place. A link `/settings?open=<id>` opens a section on its tab.

## UC-J01 See whether configuration is in order

Actors: Owner
Scenes:

- **S1 Sentence and counts (main).** One sentence says everything is in order or names the sections
  that need attention; a tab with such a section carries a count.
- **S2 Opens where attention is.** With no tab chosen, the page opens on the first tab needing
  attention, else General.
- **S3 Deep link.** `/settings?open=host-access` opens Host access on the Access tab.
- **S4 Not an owner.** Operators and viewers see Appearance and a note that owners manage the rest.

Grounding: `docs/help/settings.md`; e2e (settings scoped to `#<id>`).

## UC-J02 Personal appearance

Actors: Any signed-in person
Scenes:

- **S1 Theme (main).** General > Appearance > Theme: Light, Dark, System.
- **S2 Assistant panel.** Docked or Overlay.

## UC-J03 Check the realm

Actors: Owner
Scenes:

- **S1 Realm section (main).** General > Realm shows the manifest in use, its version and any
  deprecated variables still loaded.

Grounding: `docs/adopting.md`; e2e `realm.spec.ts`.

## UC-J04 Manage people and roles

Actors: Owner
Scenes:

- **S1 Add a binding (main).** Access > People: add a person (subject or group), a role and a scope.
- **S2 Change or remove.** Change a role; remove a binding.
- **S3 Last owner (failure).** Removing the last owner binding is refused.

Grounding: `docs/authorization.md`; e2e `authorization.spec.ts`.

## UC-J05 Set up host access

Actors: Owner; Hosts
Scenes:

- **S1 Add a host (main).** Access > Host access > "Add host": Entity, Address, Port, Hygiene user
  and its Key variable name, optional Patch and Drill users; "Save host". The line says "Not tested
  yet."
- **S2 Test.** "Test" on the line: "Signs in." or the failure with a mark.
- **S3 Test all.** Tests each enabled host one after another.
- **S4 Edit, disable, reset.** "Edit" shows the address and four accounts with where each value
  comes from; "Disable", "Enable", "Reset".
- **S5 No key in the form.** There is no field that takes a key itself (R4).

Grounding: `docs/help/set-up-host-access.md`; e2e `host-access.spec.ts`.

## UC-J06 Leave a disk out of backups

Actors: Owner
Scenes:

- **S1 Add (main).** Sources > Skipped disks > "Add skipped disk": VMID, disk (`scsi1`), reason;
  "Save". Backup plans for that VM leave it out and say so (UC-D06 S2).
- **S2 Edit, disable, remove.** "Edit" shows its state and the command; "Disable", "Remove" ("Reset"
  for a disk from the skip file).

Grounding: `docs/help/backups-report.md`, `docs/backups.md`.

## UC-J07 Manage credentials and agent keys

Actors: Owner
Scenes:

- **S1 Create an agent key (main).** Access > Agent keys: name, tier (the most it may do), servers,
  repositories; the key is shown once; the line shows tier and last used.
- **S2 Edit and revoke.** "Edit" shows prefix, servers, repositories, changes tier, "Revoke"; a
  revoked key is refused at once.
- **S3 Old page.** `/agent-keys` leads here.
- **S4 Credentials.** Access > Credentials (owner-only) shows the broker mode for each target.

Grounding: `docs/help/settings.md`, `docs/credentials.md`; e2e `credentials.spec.ts`, `mcp-gateway.spec.ts`.

## UC-J08 Configure agent runtimes

Actors: Owner
Scenes:

- **S1 Add Hermes (main).** Access > Agent runtimes: add a runtime with its address and key variable;
  "Check" says it answers.
- **S2 One at a time.** Adding a second is refused or replaces the first, saying so.

Grounding: `docs/agent-runtimes.md`.

## UC-J09 Add sources the assistant reads

Actors: Owner; Knowledge sources
Scenes:

- **S1 Add a wiki (main).** Sources > Wikis > "Add wiki": Name, Label, Folder, Version; "Save wiki";
  the line shows notes count, version, problems. A question the wiki answers cites it.
- **S2 Wiki cannot be read (failure).** "Cannot be read".
- **S3 Edit, disable, remove, reset.** As described for wikis from the file.
- **S4 Context engines.** "Open the context engines" goes to `/estate/engines`.
- **S5 Source of truth.** NetBox connection state and last sync.

Grounding: `docs/help/add-a-wiki.md`; e2e `wikis.spec.ts`, `mcp-sources.spec.ts`.

## UC-J10 Add an adapter plugin

Actors: Owner; Plugin
Scenes:

- **S1 Plugin answers (main).** Sources > Adapter plugins lists the example plugin with the ports it
  fills; "Check" passes.
- **S2 Plugin down (failure).** "Check" fails and says why; its ports read as unreachable sources.

Grounding: `docs/plugins.md`; e2e `plugins.spec.ts`.

## UC-J11 Add an MCP server, bundles and delegation

Actors: Owner; MCP upstream
Scenes:

- **S1 Add a server (main).** Sources > MCP servers > "Add server"; the line shows status and tools
  offered; "Check" tests it.
- **S2 Tool policy.** "Edit" sets which tools are offered.
- **S3 Bundle.** Under Tool bundles, add a bundle with `ext.<server>.<tool>` rows (a trailing `*`
  allowed); its address shows in its edit window. A bundle from config shows "from config" and
  "Reset".
- **S4 Delegation.** Under Delegation pick an adapter, audience, scopes, lifetime; "None" returns to
  the shared header.
- **S5 Limits.** Read-only text: calls a minute, burst, calls left now.

Grounding: `docs/help/tool-bundles.md`, `docs/help/delegation.md`, `docs/mcp-gateway.md`;
e2e `mcp-gateway.spec.ts`.

## UC-J12 Choose models and keep data local

Actors: Owner; Model providers
Scenes:

- **S1 Add a provider (main).** Assistant > Models > "Add provider": name, address, key variable;
  "Save provider"; "Test": "Answered".
- **S2 Assign roles.** "Edit" on answer, judge, tools or draft; pick provider and model; "Save role".
  "Use the file's choice" drops the change.
- **S3 Local only.** Turn on "Local only"; a provider off the private network is refused by name.
- **S4 Off-network list.** "Sends data off the local network" lists every integration that does.

Grounding: `docs/help/use-local-models.md`, `docs/models.md`; e2e `models.spec.ts`.

## UC-J13 Measure answer quality

Actors: Owner; Assistant; Judge; Guard
Scenes:

- **S1 Run a golden set (main).** Assistant > Answer quality: "Run" on a set; "Details" shows rates,
  trend, "Cases".
- **S2 Task cases.** pass@1, pass^k, Flips; a failed trial's "Transcript".
- **S3 Judge check.** "Run judge check": true positive and true negative rates with 95% intervals;
  "Judge below the quality bar" when under.
- **S4 Guard row.** Off: "The guard is off. Nothing is screened." On: "Run" scores each adapter and
  the chain.
- **S5 Compare models.** Choose set, role, two to eight models, "Compare"; side-by-side results;
  "Cancel comparison"; manual runs refused meanwhile.

Grounding: `docs/help/settings.md`, `docs/help/guard.md`; e2e `evals.spec.ts`.

## UC-J14 Alerts, expiry windows and audit export

Actors: Owner; Audit collector
Scenes:

- **S1 Expiry windows (main).** Alerts and audit > Expiry windows: notice and soon days; "Save
  windows"; the Expiry report re-sorts; "Clear overrides".
- **S2 Audit export.** "Set up audit export": Endpoint, "Add header" (Header name, Variable name,
  Text before); "Save audit export"; the section shows the last push and any error.
- **S3 Reset and turn off.** "Reset to file values"; "Turn push off" keeps the settings.

Grounding: `docs/help/export-audit-spans.md`; e2e `audit-export.spec.ts`, `expiry.spec.ts`.

## UC-J15 Watch the sandboxes

Actors: Owner; Sandbox; Reaper
Scenes:

- **S1 Sandbox section (main).** Shows adapter, limits, how many are open, when the reaper last ran,
  open and recently closed sandboxes with who opened them and why.
- **S2 Close.** "Close" closes an open one.
- **S3 Off.** With `IP_SANDBOX` unset the section says sandboxes are off.

Grounding: `docs/help/sandbox-checks.md`, `docs/sandbox/`.

## UC-J16 Logs and storage sources

Actors: Owner
Scenes:

- **S1 Logs (main).** Sources > Logs shows the log store and whether it answers.
- **S2 Storage.** Sources > Storage lists storage instances and their state.
