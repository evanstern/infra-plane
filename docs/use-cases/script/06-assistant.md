# Script: F. Assistant

Use cases: [06-assistant.md](../06-assistant.md). One test per scene, in the order of the use case file.

**State this file expects at its start:** the demo seed, freshly started (`docker compose -f deploy/compose.demo.yaml down -v`, then `up -d --build --wait`), signed in as the demo Owner (`operator@example.internal`). The assistant panel is closed. There are no conversations yet, no memory notes, the guard is off (`IP_GUARD` is not set in the demo compose) and memory is on (`IP_MEMORY=git`). The model is the **scripted demo model** (`deploy/demo/llm.json`, `packages/llm-fake/src/demo.ts`): it answers only the prompts quoted in these tests. Every other prompt gets "No answer." Tests that change the world say so in Setup and put it back in Reset. Tests run top to bottom; a few reuse the conversations of earlier tests but none needs them.

**Prompts the scripted model answers** (quote them exactly):

| Prompt                                                              | What the demo model does                                                                          |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `Which VMs are running on node-a, and where is the backup runbook?` | Two cited sentences: a live one (VMs running on node-a) and a document one (the backup runbook).  |
| `Is that runbook current?`                                          | A follow-up: two sentences that cite the earlier runbook handle.                                  |
| `Which VMs are stopped?`                                            | One live sentence naming the stopped VMs.                                                         |
| `What is the warranty on the coffee machine?`                       | Abstains ("No answer.").                                                                          |
| `Does demo-web have a GPU?`                                         | One sentence the judge marks unsupported.                                                         |
| `Why is demo-web configured like this?`                             | A decision record and a merged pull request (history source).                                     |
| `How do I create a schedule?`                                       | Reads the app's help wiki, cites "App docs", names the page `/agents`.                            |
| `restart demo-web`                                                  | Reads the VM list, then proposes a `vm.reboot` plan (a plan block). Never applies it.             |
| `demo ext echo <text>`, `demo ext restart <name>`                   | Calls the pass-through tool `echo` (a read) or `restart_thing` (a plan) of the demo MCP upstream. |
| `Look at the VM demo-web and remember what you find.`               | Reads the VM, then files a pending memory note "What demo-web is doing".                          |

**Override files used by Setup.** They live in `/tmp`, not in the repository. Create the one a test names, apply it, and in Reset go back with `docker compose -f deploy/compose.demo.yaml up -d --wait app`.

```sh
# guard on (the fake guard: text with [[guard:flag]] is flagged, [[guard:block]] is blocked)
cat > /tmp/ip-guard.yaml <<'EOF'
services:
  app:
    environment:
      IP_GUARD: fake
EOF
# guard down (an http-classifier at a closed port, so every screening call fails)
cat > /tmp/ip-guard-down.yaml <<'EOF'
services:
  app:
    environment:
      IP_GUARD: http-classifier
      IP_GUARD_CLASSIFIER_URL: http://127.0.0.1:9/classify
EOF
# accepted memory notes live 10 days, so they fall inside the 14-day expiry window
cat > /tmp/ip-memory-ttl.yaml <<'EOF'
services:
  app:
    environment:
      IP_MEMORY_TTL_DAYS: "10"
EOF
# memory off (needs Docker Compose 2.24 or newer for the reset tag)
cat > /tmp/ip-memory-off.yaml <<'EOF'
services:
  app:
    environment:
      IP_MEMORY: !reset null
      IP_MEMORY_GIT_DIR: !reset null
EOF
```

Apply one with `docker compose -f deploy/compose.demo.yaml -f /tmp/ip-guard.yaml up -d --wait app` (swap the file name).

---

## UC-F01 Ask a question and trust the answer

### F01-S1 Ask in the panel

| Use case  | Actor | Help note                        | e2e today                           | Automate |
| --------- | ----- | -------------------------------- | ----------------------------------- | -------- |
| UC-F01 S1 | Owner | assistant, citations-and-sources | qa.spec.ts, assistant-panel.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/estate`, panel closed
**Setup:** none

| #   | Do                                                                       | Expect                                                                                                 |
| --- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| 1   | Choose "Assistant" in the top bar (or press Ctrl or Cmd+J)               | A panel named "Assistant" opens beside the page. The cursor is in the field "Ask the assistant".       |
| 2   | Type `Which VMs are running on node-a, and where is the backup runbook?` | The text shows in the field. The field's hint is "Ctrl or Cmd+Enter to send".                          |
| 3   | Press Ctrl or Cmd+Enter                                                  | A turn "Question 1" appears with your question. "Searching sources..." may show first.                 |
| 4   | Watch the answer                                                         | Two sentences arrive one at a time. The first says "demo-web and demo-db are running on node-a".       |
| 5   | Read the second sentence                                                 | It says the backup runbook is kept at `runbooks/demo-web.md`.                                          |
| 6   | Wait until the turn is done (up to 60 seconds)                           | Each sentence ends in a citation chip. Both chips settle to "supported".                               |
| 7   | Read the line under the answer                                           | "Cited" names the sources used, and a pill counts the citations: "supported" 2.                        |
| 8   | Hover the first chip (the live read)                                     | A card shows Source, Version and "Last updated" as "as of" and a time.                                 |
| 9   | Hover the second chip (the document)                                     | The card shows "docs: Backup runbook", a Version, "as indexed" and a time, and a link "Open original". |
| 10  | Read the "Sources searched" line                                         | It starts with docs, history, notes (personal), hypervisor and ends with memory.                       |
| 11  | Type `How do I create a schedule?` in "Ask the assistant" and send it    | A new turn answers from the help wiki and ends with "Do this on the page /agents".                     |
| 12  | Hover the chip of the first sentence of that turn                        | The card names the source "App docs" and shows the app's release as its Version.                       |

**Reset:** none (the conversation stays in the history)
**Notes:** Rows 11 and 12 are read from the code (`apps/web/app/lib/personal-sources.ts:73`, the how-to rule in `packages/llm-fake/src/demo.ts`). No Playwright spec asks a how-to question yet. The Ask page's own placeholder, "How do I restart demo-web?", does not hit a help note with the demo model (no title word in common), so it is not used.

### F01-S2 Citation checked

| Use case  | Actor | Help note             | e2e today  | Automate |
| --------- | ----- | --------------------- | ---------- | -------- |
| UC-F01 S2 | Owner | citations-and-sources | qa.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/ask`
**Setup:** none

| #   | Do                                                                                                                            | Expect                                                                                       |
| --- | ----------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| 1   | In "Ask a question" type the Q1 prompt (`Which VMs are running on node-a, and where is the backup runbook?`) and choose "Ask" | The page moves to `/ask/<id>`. The first chip shows "checking" before it settles.            |
| 2   | Wait until the chips settle                                                                                                   | Both chips show "supported". The pill under the answer says "supported" 2.                   |
| 3   | In "Ask a follow-up" type `Is that runbook current?` and choose "Ask"                                                         | A second turn stays in the same conversation. Its chips cite the earlier handle.             |
| 4   | Choose "New conversation", then in "Ask a question" type `Does demo-web have a GPU?` and choose "Ask"                         | One sentence says demo-web has a dedicated GPU attached.                                     |
| 5   | Wait for the judge                                                                                                            | The chip of that sentence shows "unsupported" and the sentence is struck through.            |
| 6   | Read the line under the answer                                                                                                | A pill says "unsupported" 1.                                                                 |
| 7   | Hover the unsupported chip                                                                                                    | The card shows the excerpt the judge read, so you can see why it does not support the claim. |

**Reset:** none
**Notes:** An unsupported chip is a level-3 verdict. A sentence whose handle does not exist, or whose citations all fail the earlier checks, is taken back instead ("Retracted: ..."); the demo has no prompt for that.

### F01-S3 Live state

| Use case  | Actor | Help note             | e2e today                   | Automate |
| --------- | ----- | --------------------- | --------------------------- | -------- |
| UC-F01 S3 | Owner | citations-and-sources | qa.spec.ts, history.spec.ts | partly   |

**Start:** demo seed · signed in as Owner · at `/ask`
**Setup:** `pnpm demo:fake stop demo-web` (a second VM goes stopped out of band)

| #   | Do                                                                                            | Expect                                                                               |
| --- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| 1   | In "Ask a question" type `Is demo-ci short of memory?` and choose "Ask"                       | GAP-L4-1: the scripted model has no rule for this prompt. The turn ends "No answer." |
| 2   | In "Ask a question" (after "New conversation") type `Which VMs are stopped?` and choose "Ask" | One sentence names demo-web and demo-off as stopped, with a live chip.               |
| 3   | Hover the chip                                                                                | The card shows "as of" and a time that is a few seconds old.                         |
| 4   | Run `pnpm demo:fake start demo-web` in a shell                                                | The terminal prints `demo-web: started`.                                             |
| 5   | In "Ask a follow-up" type `Which VMs are stopped?` and choose "Ask"                           | The new answer names only demo-off, with a newer "as of" time. Nothing is reused.    |

**Reset:** `pnpm demo:fake start demo-web` (already done in row 4)
**Notes:** Row 1 shows what the use case example needs from a real model. Memory pressure of demo-ci is on its VM page, under the resources tab.

### F01-S4 Abstain

| Use case  | Actor | Help note | e2e today                   | Automate |
| --------- | ----- | --------- | --------------------------- | -------- |
| UC-F01 S4 | Owner | assistant | qa.spec.ts, capture.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/ask`
**Setup:** none

| #   | Do                                                                                      | Expect                                                                                                            |
| --- | --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| 1   | In "Ask a question" type `What is the warranty on the coffee machine?` and choose "Ask" | The page moves to `/ask/<id>`.                                                                                    |
| 2   | Wait for the turn to finish                                                             | No answer sentence. A line starts "No answer." GAP-L4-2: it does not say "I could not find this in your sources". |
| 3   | Read the rest of that line                                                              | "No source supports an answer to this question."                                                                  |
| 4   | Read the line under it                                                                  | "Sources searched:" names every source that was asked.                                                            |
| 5   | Look for a "Capture" button                                                             | There is none: an abstained answer offers no Capture menu.                                                        |
| 6   | Choose "Open a research item"                                                           | A link "See it in the inbox" appears.                                                                             |
| 7   | Choose "See it in the inbox"                                                            | The Inbox opens. A row "Research: What is the warranty on the coffee..." is listed.                               |

**Reset:** In the Inbox open the "Research: What is the warranty..." item and dismiss it.
**Notes:** The tracked question is the research item (docs/knowledge-capture.md). Asking the same question twice opens one item.

### F01-S5 Connection drops mid-answer

| Use case  | Actor | Help note             | e2e today | Automate |
| --------- | ----- | --------------------- | --------- | -------- |
| UC-F01 S5 | Owner | citations-and-sources | none      | partly   |

**Start:** demo seed · signed in as Owner · at `/ask`, browser dev tools open
**Setup:** none

| #   | Do                                                                                                                                       | Expect                                                                                  |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| 1   | In "Ask a question" type the Q1 prompt (`Which VMs are running on node-a, and where is the backup runbook?`) and press Ctrl or Cmd+Enter | The first sentence starts to arrive.                                                    |
| 2   | As soon as the first sentence shows, set the network to "Offline" in the dev tools                                                       | The turn stops. The second sentence does not arrive.                                    |
| 3   | Read the turn                                                                                                                            | "The connection ended before the answer finished. Open citations show as not verified." |
| 4   | Read the chip of the first sentence                                                                                                      | It shows "not verified", not "supported".                                               |
| 5   | Hover that chip                                                                                                                          | The card says "Not verified:" with a reason, for example "the check was interrupted".   |
| 6   | Set the network back to "No throttling"                                                                                                  | The page works again.                                                                   |

**Reset:** none (network restored in row 6)
**Notes:** The window is short: each sentence waits 400 ms and each judge call 250 ms in the demo model. In Playwright use `context.setOffline(true)` after the first sentence shows.

### F01-S6 Model has no tools

| Use case  | Actor | Help note                   | e2e today      | Automate |
| --------- | ----- | --------------------------- | -------------- | -------- |
| UC-F01 S6 | Owner | assistant, use-local-models | models.spec.ts | partly   |

**Start:** demo seed · signed in as Owner · at `/settings?open=models`
**Setup:** none (the test changes a role in Settings)

| #   | Do                                                                                                                          | Expect                                                                  |
| --- | --------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| 1   | Under "Roles" choose "Edit tools role"                                                                                      | A dialog "Edit the tools role" opens. Provider is `local-fake`.         |
| 2   | In "tools provider" choose `cloud-fake`, then choose "Save role"                                                            | The dialog closes. The tools role row shows "Tools not available".      |
| 3   | Go to `/estate/vms/9001` and choose "Assistant"                                                                             | The panel opens. The bar under its header reads "Tools not available".  |
| 4   | Choose that bar                                                                                                             | The panel lists "Tools here", with the view's tools and the "Base set". |
| 5   | In "Ask the assistant" type the Q1 prompt (`Which VMs are running on node-a, and where is the backup runbook?`) and send it | The answer is still given, with citations, from what retrieval found.   |
| 6   | Go back to `/settings?open=models`, choose "Edit tools role"                                                                | The dialog shows provider `cloud-fake`.                                 |
| 7   | Choose "Use the file's choice"                                                                                              | The role goes back to `local-fake` and "Tools available".               |

**Reset:** Row 7 puts the role back. Check the tools row reads "Tools available".
**Notes:** The tool-calling flag comes from the provider (`toolCalling: "off"` for `cloud-fake` in `deploy/demo/llm.json`). The panel text is `toolCountText` in `apps/web/app/components/assistant/context-bar.tsx:13`.

### F01-S7 History source

| Use case  | Actor | Help note | e2e today       | Automate |
| --------- | ----- | --------- | --------------- | -------- |
| UC-F01 S7 | Owner | assistant | history.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/estate/vms/9001/changes`
**Setup:** none

| #   | Do                                                            | Expect                                                                                                                        |
| --- | ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| 1   | Press Ctrl or Cmd+J                                           | The panel opens on the Changes tab of demo-web.                                                                               |
| 2   | Choose the suggestion "Why is demo-web configured like this?" | The text fills "Ask the assistant".                                                                                           |
| 3   | Choose "Ask"                                                  | A turn starts.                                                                                                                |
| 4   | Wait for it to finish                                         | The answer names "Pull request #11".                                                                                          |
| 5   | Read "Sources searched"                                       | It includes "history".                                                                                                        |
| 6   | Count the chips                                               | Two chips: the decision record and the pull request.                                                                          |
| 7   | Hover the second chip                                         | The card says "history: #11 Pin the demo-web image" and has a link "Open original" to the pull request on `example.internal`. |

**Reset:** none
**Notes:**

---

## UC-F02 Use the assistant in the context of a page

### F02-S1 Knows the page

| Use case  | Actor | Help note | e2e today               | Automate |
| --------- | ----- | --------- | ----------------------- | -------- |
| UC-F02 S1 | Owner | assistant | assistant-panel.spec.ts | partly   |

**Start:** demo seed · signed in as Owner · at `/estate/vms/9001`
**Setup:** none

| #   | Do                                                                            | Expect                                                                                  |
| --- | ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| 1   | Choose "Assistant"                                                            | The panel opens. Its bar names "demo-web" and counts its tools, for example "9 tools".  |
| 2   | Choose the bar                                                                | The detail opens. "Context sent:" shows the VM id 9001. "Profile estate.vm" is listed.  |
| 3   | In "Ask the assistant" type `what's wrong here?` and send it                  | GAP-L4-3: the scripted model does not read the page context. The turn ends "No answer." |
| 4   | Choose "Open in Ask"                                                          | The Ask page opens at `/ask/<id>`. The turn shows "Asked on VM".                        |
| 5   | Go back to `/estate/vms/9001` and send `Look at the VM demo-web` in the panel | The turn shows 2 tool calls (`list_vms`, `get_vm`) and ends without a plan.             |

**Reset:** none
**Notes:** Rows 1 and 2 prove the page's ids reach the assistant; row 3 is where a real model answers about demo-web without being told its name. Row 5 is the closest the demo model gets: it reads the VM the prompt names.

### F02-S2 Tools here

| Use case  | Actor | Help note                 | e2e today                                           | Automate |
| --------- | ----- | ------------------------- | --------------------------------------------------- | -------- |
| UC-F02 S2 | Owner | effect-classes, assistant | assistant-panel.spec.ts, pass-through-tools.spec.ts | partly   |

**Start:** demo seed · signed in as Owner · at `/inbox`
**Setup:** none

| #   | Do                                                                 | Expect                                                                                                                                                                                          |
| --- | ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Choose "Assistant"                                                 | The panel opens with a card "Here I can".                                                                                                                                                       |
| 2   | Read the card                                                      | Four suggestions: "Summarise what cannot wait", "Show only the backup items" (this view), "Snooze the drift item until Monday" (asks first), "Draft plans for the backup items" (makes a plan). |
| 3   | Choose the bar under the panel header                              | "Tools here" opens.                                                                                                                                                                             |
| 4   | Read the sections                                                  | "This view puts first" lists the Inbox tools, for example `inbox_list` and `get_plan`. "Base set" follows.                                                                                      |
| 5   | Find `inbox_snooze` and `inbox_dismiss`                            | Each has the mark "asks first".                                                                                                                                                                 |
| 6   | Find `plan_change`                                                 | It has the mark "makes a plan" and lists the plan kinds `vm.backup, cert.renew`.                                                                                                                |
| 7   | Find a `ui.` tool of the view, for example `ui.filter`             | It has the mark "this view". A tool that only reads has no mark.                                                                                                                                |
| 8   | Go to `/estate/vms/9001` with the panel open and read "Here I can" | "Investigate why this VM is down" has the mark "starts a run". "Take a snapshot before the change" has "makes a plan".                                                                          |

**Reset:** none
**Notes:** The marks and their words are in `packages/ui/src/components/ds/effect-mark.tsx:7`. The suggestions are in `packages/core/src/app/assist/profiles.ts` (Inbox at line 93, VM at line 135).

### F02-S3 Panel stays across pages

| Use case  | Actor | Help note | e2e today               | Automate |
| --------- | ----- | --------- | ----------------------- | -------- |
| UC-F02 S3 | Owner | assistant | assistant-panel.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/estate/vms/9001`, panel docked at 1440 px wide
**Setup:** none

| #   | Do                                                                                                             | Expect                                                                               |
| --- | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| 1   | Choose "Assistant" and ask the Q1 prompt (`Which VMs are running on node-a, and where is the backup runbook?`) | The turn finishes. The address does not change.                                      |
| 2   | In the tabs of the VM choose "Backups"                                                                         | The address ends `/backups`. The panel stays open with its turn.                     |
| 3   | Look in the panel above the prompt                                                                             | One card "Now looking at" says "Backups tab".                                        |
| 4   | Read the bar under the panel header                                                                            | It names "Backups tab" and its tool count changed in place.                          |
| 5   | Choose the tab "Snapshots"                                                                                     | Still one card, now saying "Snapshots tab".                                          |
| 6   | Choose the tab "Overview"                                                                                      | The card is gone (you are back on the view of the last turn).                        |
| 7   | Choose "Backups" again and ask the Q1 prompt again                                                             | A one-line marker "Now looking at: demo-web · Backups tab" sits before the new turn. |

**Reset:** none
**Notes:** If the tools list is open, it stays open and only its text changes.

### F02-S4 Docked or overlay

| Use case  | Actor | Help note | e2e today               | Automate |
| --------- | ----- | --------- | ----------------------- | -------- |
| UC-F02 S4 | Owner | assistant | assistant-panel.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/settings?open=appearance`, window 1440 px wide
**Setup:** none

| #   | Do                                                                                      | Expect                                                                                              |
| --- | --------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| 1   | Read the radios                                                                         | "Docked" is selected.                                                                               |
| 2   | Go to `/estate` and choose "Assistant"                                                  | The panel sits beside the page. The estate tree is hidden under 1600 px, and a button "Tree" shows. |
| 3   | Ask the Q1 prompt (`Which VMs are running on node-a, and where is the backup runbook?`) | The turn finishes.                                                                                  |
| 4   | In the panel choose "Panel mode: docked"                                                | The button now says "Overlay". The panel floats over the page.                                      |
| 5   | In the top bar choose "Plans"                                                           | The panel closes with the navigation.                                                               |
| 6   | Choose "Assistant"                                                                      | The same conversation is back, with one "Now looking at" card.                                      |
| 7   | Go to `/settings?open=appearance` and choose the radio "Docked"                         | The radio is selected and stays after a reload.                                                     |

**Reset:** Row 7 sets the mode back to "Docked".
**Notes:** Between 700 and 1000 px the panel always lies over the page and has no mode button. Below 700 px it is a sheet with "Minimise assistant".

---

## UC-F03 Ask for a change in plain words

### F03-S1 Plan block in chat

| Use case  | Actor | Help note                     | e2e today                  | Automate |
| --------- | ----- | ----------------------------- | -------------------------- | -------- |
| UC-F03 S1 | Owner | assistant, plans-and-approval | pass-through-tools.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/estate/vms/9001`, panel open
**Setup:** none

| #   | Do                                                         | Expect                                                                                                                                                |
| --- | ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | In "Ask the assistant" type `restart demo-web` and send it | GAP-L4-4: the scripted model has no rule for "Take a snapshot of demo-web called before-upgrade". `restart demo-web` is the prompt that makes a plan. |
| 2   | Wait for the turn to finish                                | The turn shows a tool-call line (`list_vms`, `plan_change`) and one plan block.                                                                       |
| 3   | Read the block                                             | A title, the badge "Plan status: pending", one sentence and up to three facts. A button "N more facts" shows when there are more.                     |
| 4   | Read the buttons                                           | "Approve and run", "Approve only" and "Reject", then a line that says when the plan lapses.                                                           |
| 5   | Read the foot of the block                                 | Links "N steps", "Exactly what will run", "What it touches" and "Open the plan".                                                                      |
| 6   | Point at "Exactly what will run"                           | The link ends `#raw`. "What it touches" ends `#touches`, the steps link ends `#steps`.                                                                |
| 7   | Choose "Reject"                                            | The badge changes to "Plan status: rejected". The block says who rejected it and "Nothing ran."                                                       |

**Reset:** none (a rejected plan stays in history)
**Notes:** The use case names a snapshot. With a real model, replace row 1 with `Take a snapshot of demo-web called before-upgrade`. The block, its buttons and its foot are `packages/ui/src/components/ds/plan-block.tsx`.

### F03-S2 Approve and run from chat

| Use case  | Actor | Help note                 | e2e today                  | Automate |
| --------- | ----- | ------------------------- | -------------------------- | -------- |
| UC-F03 S2 | Owner | assistant, approve-a-plan | pass-through-tools.spec.ts | partly   |

**Start:** demo seed · signed in as Owner · at `/estate/vms/9001`, panel open
**Setup:** none

| #   | Do                                             | Expect                                                                                     |
| --- | ---------------------------------------------- | ------------------------------------------------------------------------------------------ |
| 1   | Send `restart demo-web` in "Ask the assistant" | A plan block shows with "Plan status: pending".                                            |
| 2   | Choose "Approve and run"                       | The block shows "Step 1 of N: <step name>" with a bar and "It keeps running if you leave." |
| 3   | Wait for it                                    | The badge changes to "Plan status: applied".                                               |
| 4   | Read the block                                 | "Done." and the time it took.                                                              |
| 5   | Choose "Open the plan" in the foot             | The plan page shows the plan as applied, approved in chat.                                 |
| 6   | Open the Audit page                            | A row for the approval and one for the apply exist for the plan.                           |

**Reset:** none (the fake VM is running again)
**Notes:** The fake hypervisor is quick, so the "Step n of m" line may show for under a second. Use "Approve only", then "Run now" in the block, to hold it.

### F03-S3 Destructive in chat

| Use case  | Actor | Help note                             | e2e today | Automate |
| --------- | ----- | ------------------------------------- | --------- | -------- |
| UC-F03 S3 | Owner | assistant, approve-a-destructive-plan | none      | no       |

**Start:** a stack with a real model in Settings > Models and a snapshot `before-upgrade` on demo-web · signed in as Owner · at `/estate/vms/9001`, panel open
**Setup:** On the "Snapshots" tab of demo-web take a snapshot called `before-upgrade`. Point the roles of Settings > Models at a real model that can call tools.

| #   | Do                                          | Expect                                                                                                   |
| --- | ------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| 1   | Send `Roll back demo-web to before-upgrade` | GAP-L4-5: the scripted demo model has no rollback rule, so the demo cannot show this.                    |
| 2   | Read the plan block                         | A title, the badge "Plan status: pending" and a line "Destructive. Review and approve on the plan page." |
| 3   | Look for buttons                            | None of "Approve and run", "Approve only" or "Reject".                                                   |
| 4   | Choose "Open the plan page"                 | The plan page opens on a destructive plan, with the loss to acknowledge.                                 |

**Reset:** Reject the plan on its plan page. Delete the snapshot `before-upgrade` through its plan.
**Notes:** Rollback is destructive in `packages/core/src/domain/risk.ts:17`. The chat block never offers it a button (`plan-block.tsx`, the destructive branch).

### F03-S4 Asks first

| Use case  | Actor | Help note      | e2e today | Automate |
| --------- | ----- | -------------- | --------- | -------- |
| UC-F03 S4 | Owner | effect-classes | none      | no       |

**Start:** a stack with a real model · signed in as Owner · at `/inbox` with at least one item
**Setup:** Point the roles of Settings > Models at a real model that can call tools.

| #   | Do                                                     | Expect                                                                                                                                                                                                                |
| --- | ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | In the panel send `Snooze the drift item until Monday` | GAP-L4-6: the use case names "set a status note", but no view offers that tool. The tools that ask first are `inbox_snooze`, `inbox_dismiss` and `start_investigation`. The scripted model also has no rule for them. |
| 2   | Wait for the turn                                      | A confirmation block asks to snooze the item. Nothing is written yet.                                                                                                                                                 |
| 3   | Look at the item in the Inbox                          | It is still listed, not snoozed.                                                                                                                                                                                      |
| 4   | Choose the confirm button in the block                 | The block settles. The item moves to the snoozed list.                                                                                                                                                                |

**Reset:** In "Snoozed and dismissed" choose "Undo" on the item.
**Notes:** `set_status_note` is an operator tool of the household page (`packages/core/src/app/operations/household.ts`), not a tool of any assistant profile (`packages/core/src/app/assist/profiles.ts`).

### F03-S5 Go to a page

| Use case  | Actor | Help note | e2e today | Automate |
| --------- | ----- | --------- | --------- | -------- |
| UC-F03 S5 | Owner | assistant | none      | no       |

**Start:** a stack with a real model · signed in as Owner · at `/inbox`, panel open
**Setup:** Point the roles of Settings > Models at a real model that can call tools.

| #   | Do                                        | Expect                                                              |
| --- | ----------------------------------------- | ------------------------------------------------------------------- |
| 1   | Send `What does the backups report show?` | The assistant may offer to open the page. The page does not change. |
| 2   | Send `Take me to the backups report`      | GAP-L4-7: the page opens at once. There is no "yes" step.           |
| 3   | Read the turn                             | A line "On this page: Went to <address>." with an "Undo" button.    |
| 4   | Choose "Undo"                             | You are back on `/inbox`.                                           |

**Reset:** none
**Notes:** The model is told to call the navigate tool only when you asked to go (`packages/core/src/app/qa-prompts.ts:28`). The panel performs it with no further question and keeps Undo (`apps/web/app/components/assistant/assistant-provider.tsx:233`).

### F03-S6 Refused by policy

| Use case  | Actor  | Help note                 | e2e today             | Automate |
| --------- | ------ | ------------------------- | --------------------- | -------- |
| UC-F03 S6 | Viewer | assistant, write-a-policy | authorization.spec.ts | partly   |

**Start:** demo seed · signed in as Viewer · at `/estate/vms/9001`
**Setup:** `DEMO_USER=viewer@example.internal docker compose -f deploy/compose.demo.yaml up -d fake-issuer`, then sign out and in.

| #   | Do                                             | Expect                                                                                                                                               |
| --- | ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Choose "Assistant"                             | The panel opens. (If it does not open for a Viewer, record that in Notes and stop.)                                                                  |
| 2   | Send `restart demo-web`                        | The turn ends without a plan block.                                                                                                                  |
| 3   | Open the tool-call line                        | A row `plan_change` with the pill "refused".                                                                                                         |
| 4   | Read the sentences of the answer               | GAP-L4-8: the scripted model writes only the document sentence about restarting. It does not say the call was not allowed or name the policy reason. |
| 5   | Sign in as Owner (see Reset) and open `/audit` | A refused row for `plan_change` by the Viewer exists, with the deciding policy.                                                                      |

**Reset:** `docker compose -f deploy/compose.demo.yaml up -d fake-issuer`, then sign out and in as Owner.
**Notes:** The refusal shapes are in `packages/core/src/app/qa-tools.ts:398` to `:452` (not allowed on this view) and `:693` (a port refusal, such as policy). A real model should say it in one sentence; judge that by reading.

---

## UC-F04 Work on the Ask page and find old conversations

### F04-S1 Ask page

| Use case  | Actor | Help note | e2e today                           | Automate |
| --------- | ----- | --------- | ----------------------------------- | -------- |
| UC-F04 S1 | Owner | assistant | assistant-panel.spec.ts, qa.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/estate`, window 1440 px wide
**Setup:** none

| #   | Do                                                                                                             | Expect                                                                                                        |
| --- | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| 1   | Choose "Assistant" and ask the Q1 prompt (`Which VMs are running on node-a, and where is the backup runbook?`) | The turn finishes in the panel.                                                                               |
| 2   | Choose "Open in Ask"                                                                                           | The address becomes `/ask/<id>`. The first turn shows the question.                                           |
| 3   | Look at the left side                                                                                          | A rail "Conversations" with a button "New conversation" and a link per earlier conversation.                  |
| 4   | Read the current item                                                                                          | Its title starts with "Which VMs are running on node-a". Its second line shows the age and the turns.         |
| 5   | Look at "Assistant" in the top bar                                                                             | It is disabled on the Ask page.                                                                               |
| 6   | Read under the question                                                                                        | Nothing for a question asked on a plain page. A question asked on a VM page shows "Asked on VM" (see F02-S1). |

**Reset:** none
**Notes:** The line is hidden for the base view.

### F04-S2 New conversation

| Use case  | Actor | Help note | e2e today  | Automate |
| --------- | ----- | --------- | ---------- | -------- |
| UC-F04 S2 | Owner | assistant | qa.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/ask/<id>` of a finished conversation (run F04-S1 first)
**Setup:** none

| #   | Do                                                                  | Expect                                                                       |
| --- | ------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| 1   | Choose "New conversation" beside "Ask"                              | The address becomes `/ask`. The field is "Ask a question" and no turn shows. |
| 2   | Look at the rail                                                    | The earlier conversation is still listed.                                    |
| 3   | Type `What is the warranty on the coffee machine?` and choose "Ask" | A new address `/ask/<id2>`. Only one turn shows.                             |
| 4   | Look at the rail                                                    | Two conversations are listed, the new one first.                             |

**Reset:** In the Inbox dismiss the research item if you opened one.
**Notes:**

### F04-S3 Conversations list

| Use case  | Actor | Help note | e2e today  | Automate |
| --------- | ----- | --------- | ---------- | -------- |
| UC-F04 S3 | Owner | assistant | qa.spec.ts | partly   |

**Start:** demo seed · signed in as Owner · at `/agent-keys` (to make an agent question)
**Setup:** Choose "Create key": Name `manual-ask`, Tier `reversible`. Copy the key, then run `IP_AGENT_KEY=<key> pnpm demo:mcp ask_question '{"question":"Which VMs are stopped?"}'`. The output holds a citation like `[S1]` and `demo-off`.

| #   | Do                                                                         | Expect                                                                                 |
| --- | -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| 1   | Go to `/conversations`                                                     | A table with the columns "First question", "Asked by", "Turns", "Last activity".       |
| 2   | Read the rows                                                              | One row per question asked, including `Which VMs are stopped?` asked by the agent key. |
| 3   | Read "Asked by" on that row                                                | An agent tag, not an operator.                                                         |
| 4   | Choose the Q1 question in the table (`Which VMs are running on node-a...`) | The Ask page opens on that conversation with its answers and chips.                    |
| 5   | Hover a chip                                                               | The card shows the citation as it was cited.                                           |
| 6   | Choose "All conversations" in the rail                                     | You are back on `/conversations`.                                                      |

**Reset:** On `/agent-keys` choose "Edit manual-ask", then "Revoke manual-ask".
**Notes:** If there are more rows than one page, "Load more" shows below the table.

### F04-S4 Narrow screen

| Use case  | Actor | Help note | e2e today | Automate |
| --------- | ----- | --------- | --------- | -------- |
| UC-F04 S4 | Owner | assistant | none      | yes      |

**Start:** demo seed · signed in as Owner · at `/ask`, window 390 px wide
**Setup:** none

| #   | Do                                                   | Expect                                                                      |
| --- | ---------------------------------------------------- | --------------------------------------------------------------------------- |
| 1   | Look at the left of the page                         | No rail. A button "Conversations" shows beside the title "Ask".             |
| 2   | Choose "Conversations"                               | A dialog titled "Conversations" opens with "New conversation" and the list. |
| 3   | Press Escape                                         | The dialog closes. Focus is back on the button "Conversations".             |
| 4   | Choose "Conversations", then choose one conversation | The dialog closes and that conversation opens.                              |
| 5   | Choose "Conversations", then "Close"                 | The dialog closes.                                                          |

**Reset:** none
**Notes:** The dialog is `ConversationRailDialog` in `packages/ui/src/components/ds/conversation-rail.tsx`.

---

## UC-F05 Make an eval case from a conversation

### F05-S1 From an answer

| Use case  | Actor | Help note                 | e2e today     | Automate |
| --------- | ----- | ------------------------- | ------------- | -------- |
| UC-F05 S1 | Owner | settings (Answer quality) | evals.spec.ts | partly   |

**Start:** demo seed · signed in as Owner · at `/ask`, window 1440 px wide
**Setup:** none

| #   | Do                                                                            | Expect                                                                                               |
| --- | ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| 1   | In "Ask a question" type `Where is the backup runbook kept?` and choose "Ask" | The turn finishes with a cited answer.                                                               |
| 2   | Choose "Make eval case" under the answer                                      | A dialog "Draft eval case" opens.                                                                    |
| 3   | Read the dialog                                                               | A box "Case JSON" holds the case as formatted JSON with `"tags": ["from-conversation"]`.             |
| 4   | Read under the box                                                            | "The case is valid."                                                                                 |
| 5   | Change the box to `{ "id": "x", "question": "q", "expect": "maybe" }`         | A red alert names `expect`. The case is no longer valid.                                             |
| 6   | Read the buttons                                                              | "Save draft", "Download". There is no "Add to set" in the demo.                                      |
| 7   | Read the note above the buttons                                               | "No set file can be written here. Download the case and add it to your own set file (IP_EVAL_SETS)." |
| 8   | Choose "Download"                                                             | The browser saves a file named `<case id>.json`.                                                     |

**Reset:** none (the draft is a record)
**Notes:** Choosing a set, ticking "Write this case into the file of set ..." and "Add to set" needs `IP_EVAL_SETS` with a writable set file. The demo compose does not set it, so that path is a live check, not a demo check. Nothing is written to the repository's golden sets.

### F05-S2 From a rejected plan

| Use case  | Actor | Help note                 | e2e today | Automate |
| --------- | ----- | ------------------------- | --------- | -------- |
| UC-F05 S2 | Owner | settings (Answer quality) | none      | partly   |

**Start:** demo seed · signed in as Owner · at `/estate/vms/9001`, panel open
**Setup:** In the panel send `restart demo-web`, then choose "Reject" on the plan block.

| #   | Do                                                                                                   | Expect                                                                                                                              |
| --- | ---------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Choose "Open the plan" in the foot of the rejected block                                             | The plan page opens with "Plan status: rejected".                                                                                   |
| 2   | Read the row under the plan                                                                          | A button "Make eval case" and "Turns this rejected plan into a draft task case, so a run fails if the assistant proposes it again." |
| 3   | Choose "Make eval case"                                                                              | A dialog "Draft eval case" opens.                                                                                                   |
| 4   | Read the first line                                                                                  | "A task case: the prompt, a minefield on the call that was refused, and an empty expect to fill in."                                |
| 5   | Read under "Case JSON"                                                                               | A red alert lists a problem on `expect`: the case is not valid until it is filled.                                                  |
| 6   | Put `"expect": [{ "at": "/records/toolCalls/plan_change", "op": "equals", "value": 0 }]` in the JSON | The alert goes and "The case is valid." shows.                                                                                      |
| 7   | Choose "Download"                                                                                    | A file is saved.                                                                                                                    |

**Reset:** none
**Notes:** The shape of an `expect` entry is read from `evals/cases/memory/memory.json:14`. If row 6 fails validation, record the message here; it is the real shape of the rule. The forbidden action in the draft is the plan's action, `vm.reboot`.

---

## UC-F06 Capture what a conversation found

All F06 tests run on the demo's fake knowledge store and fake forge (`IP_FAKE_SOURCE=true` wires them; the store lives in memory and the forge has the placeholder repository `example/infra`). Each starts from an answered conversation: on `/ask`, ask the Q1 prompt (`Which VMs are running on node-a, and where is the backup runbook?`) and wait until the turn is done.

### F06-S1 Capture a lesson

| Use case  | Actor | Help note                   | e2e today       | Automate |
| --------- | ----- | --------------------------- | --------------- | -------- |
| UC-F06 S1 | Owner | (docs/knowledge-capture.md) | capture.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/ask/<id>` of the answered Q1 conversation, window 1440 px wide
**Setup:** none

| #   | Do                                         | Expect                                                                                          |
| --- | ------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| 1   | Under the last answer choose "Capture"     | A menu lists "Lesson", "Decision" and "Runbook change".                                         |
| 2   | Choose "Lesson"                            | "Drafting the lesson from this conversation..." shows, then a form "Edit the lesson draft".     |
| 3   | Read the "Title" field                     | It starts "Lesson: ".                                                                           |
| 4   | Change "Title" to `Restores run on node-a` | The field holds the new text. "Body" and "Tags" are editable too.                               |
| 5   | Choose "Review"                            | A confirmation shows the exact entry with the new title and the line "Undo within 15 minutes".  |
| 6   | Choose "Confirm"                           | The line settles: "wrote:" and an address `urn:infra-plane:lesson:<id>`. A button "Undo" shows. |

**Reset:** Choose "Undo" on the settled line (or run F06-S4).
**Notes:** Nothing is written before "Confirm". The entry is in the in-memory fake store and goes with a restart of the app.

### F06-S2 Decision

| Use case  | Actor | Help note                   | e2e today       | Automate |
| --------- | ----- | --------------------------- | --------------- | -------- |
| UC-F06 S2 | Owner | (docs/knowledge-capture.md) | capture.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/ask/<id>` of the answered Q1 conversation
**Setup:** none

| #   | Do                                               | Expect                                                                                                             |
| --- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| 1   | Choose "Capture", then "Decision"                | A form "Edit the decision draft" opens.                                                                            |
| 2   | Read the fields                                  | "Title", "Context", "Options" (hint "One per line."), "Choice", "Reasons" (hint "One per line."), "Notes", "Tags". |
| 3   | Type `Keep nightly backups at 02:00` in "Choice" | The field holds it.                                                                                                |
| 4   | Type two lines in "Options"                      | Two options are kept, one per line.                                                                                |
| 5   | Choose "Review"                                  | The confirmation shows the decision entry with context, options, choice and reasons.                               |
| 6   | Choose "Confirm"                                 | The settled line shows `urn:infra-plane:decision:<id>` and "Undo".                                                 |

**Reset:** Choose "Undo" on the settled line.
**Notes:** On a 390 px wide window the menu and the editor must fit with no sideways scroll (capture.spec.ts, last test).

### F06-S3 Runbook change

| Use case  | Actor | Help note                   | e2e today       | Automate |
| --------- | ----- | --------------------------- | --------------- | -------- |
| UC-F06 S3 | Owner | (docs/knowledge-capture.md) | capture.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/ask/<id>` of the answered Q1 conversation
**Setup:** none

| #   | Do                                                                       | Expect                                                                                                |
| --- | ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| 1   | Choose "Capture", then "Runbook change"                                  | A form "Choose the runbook file" with "Repository" and "File path".                                   |
| 2   | In "Repository" choose `example/infra`                                   | The repository is chosen.                                                                             |
| 3   | In "File path" type `runbooks/demo-web.md` and choose "Draft the change" | A form "Edit the runbook change draft" opens. It says the new content replaces the file as it is now. |
| 4   | Read "New content of the file"                                           | It holds the current runbook text, which starts with "Backup runbook".                                |
| 5   | Choose "Review"                                                          | A diff of the file now against the new content, and a note to close the pull request on the forge.    |
| 6   | Choose "Confirm"                                                         | A link to the draft pull request on `forge.example.internal/example/infra/pull/<n>`.                  |
| 7   | Look for "Undo"                                                          | There is none.                                                                                        |

**Reset:** `docker compose -f deploy/compose.demo.yaml restart app` (the fake forge lives in the process)
**Notes:** The pull request is a draft and nothing merges from here.

### F06-S4 Undo

| Use case  | Actor | Help note                   | e2e today       | Automate |
| --------- | ----- | --------------------------- | --------------- | -------- |
| UC-F06 S4 | Owner | (docs/knowledge-capture.md) | capture.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/ask/<id>` of the answered Q1 conversation
**Setup:** none

| #   | Do                                                   | Expect                                                                      |
| --- | ---------------------------------------------------- | --------------------------------------------------------------------------- |
| 1   | Capture a lesson as in F06-S1 up to the settled line | The settled line shows `urn:infra-plane:lesson:<id>` and "Undo".            |
| 2   | Choose "Undo"                                        | The line changes to "undid:" with the same address.                         |
| 3   | Look for "Undo"                                      | It is gone.                                                                 |
| 4   | Choose "Capture", then "Lesson" again                | A new draft opens. A capture after a settled one replaces the settled line. |

**Reset:** none
**Notes:** Undo works for 15 minutes after the write. After that the entry is removed in the knowledge store itself.

### F06-S5 Not configured

| Use case  | Actor  | Help note                   | e2e today | Automate |
| --------- | ------ | --------------------------- | --------- | -------- |
| UC-F06 S5 | Viewer | (docs/knowledge-capture.md) | none      | no       |

**Start:** demo seed · signed in as Viewer · at `/ask`
**Setup:** `DEMO_USER=viewer@example.internal docker compose -f deploy/compose.demo.yaml up -d fake-issuer`, then sign out and in.

| #   | Do                                                                                      | Expect                                                                                    |
| --- | --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| 1   | Ask the Q1 prompt (`Which VMs are running on node-a, and where is the backup runbook?`) | The turn finishes with citations. (If a Viewer cannot ask, record that and stop.)         |
| 2   | Look under the answer                                                                   | No "Capture" button. The line "Keep what this conversation found..." is not there either. |

**Reset:** `docker compose -f deploy/compose.demo.yaml up -d fake-issuer`, then sign out and in as Owner.
**Notes:** The demo cannot turn the kinds off: `IP_FAKE_SOURCE=true` wires the fake store and the fake forge (`apps/server/src/capture-wiring.ts`). A Viewer gets no menu because the options call is for operators only (`packages/core/src/app/qa-capture.ts:92`), which is a stand-in for the real check. The real check is a deployment with `IP_KNOWLEDGE_STORE` and `IP_CHANGE_REPOS` both unset: the menu must be absent for an Owner.

### F06-S6 Not the asker

| Use case  | Actor                           | Help note                   | e2e today | Automate |
| --------- | ------------------------------- | --------------------------- | --------- | -------- |
| UC-F06 S6 | Scoped operator (not the asker) | (docs/knowledge-capture.md) | none      | partly   |

**Start:** demo seed · signed in as Owner · at `/ask/<id>` of the answered Q1 conversation (copy the address)
**Setup:** After copying the address: `DEMO_USER=media@example.internal docker compose -f deploy/compose.demo.yaml up -d fake-issuer`, then sign out and in.

| #   | Do                                           | Expect                                                                                            |
| --- | -------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| 1   | Open the copied address                      | The conversation shows (or the page refuses it; record which in Notes).                           |
| 2   | If it shows, choose "Capture", then "Lesson" | The capture fails with a red message "only the operator who asked can capture this conversation". |
| 3   | Look for a form "Edit the lesson draft"      | There is none.                                                                                    |
| 4   | Open `/audit`                                | No capture row from this person.                                                                  |

**Reset:** `docker compose -f deploy/compose.demo.yaml up -d fake-issuer`, then sign out and in as Owner.
**Notes:** The rule is `packages/core/src/app/qa-capture.ts:108`. An agent key has no capture tool; check the tool list of `/mcp` for a key in tests of area K.

---

## UC-F07 Let the assistant remember, on my terms

### F07-S1 Proposed, then accepted

| Use case  | Actor | Help note | e2e today      | Automate |
| --------- | ----- | --------- | -------------- | -------- |
| UC-F07 S1 | Owner | memory    | memory.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/estate`, panel open
**Setup:** none

| #   | Do                                                                                    | Expect                                                                                                                                       |
| --- | ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | In "Ask the assistant" send `Look at the VM demo-web and remember what you find.`     | The turn finishes and shows tool calls ending in `memory_propose`.                                                                           |
| 2   | Go to `/inbox`                                                                        | An item "Memory note: What demo-web is doing" is listed.                                                                                     |
| 3   | Go to `/memory`                                                                       | The tab "Pending (1)" holds the article "What demo-web is doing".                                                                            |
| 4   | Choose "Accept"                                                                       | A group "Confirm accept" shows "Accepting adds exactly this note to memory. The assistant may quote it in later answers." and the note text. |
| 5   | Choose "Confirm accept"                                                               | The note leaves Pending. A line "Done. Undo until <hh:mm> UTC" shows for a moment.                                                           |
| 6   | Choose the tab "Accepted (1)"                                                         | The note is listed.                                                                                                                          |
| 7   | Choose "Undo" before the 15 minutes end (on the "Done." line, or open the Inbox item) | The note is pending again.                                                                                                                   |

**Reset:** On `/memory` choose "Drop" on the note (tab "Pending").
**Notes:** The Undo line vanishes when the page reloads. The note text in row 4 is "demo-web runs the demo web tier." plus the VM's notes. Row 1 is the scripted memory rule in `packages/llm-fake/src/demo.ts:521`.

### F07-S2 Cited later

| Use case  | Actor | Help note                     | e2e today | Automate |
| --------- | ----- | ----------------------------- | --------- | -------- |
| UC-F07 S2 | Owner | memory, citations-and-sources | none      | partly   |

**Start:** demo seed · signed in as Owner · at `/memory`
**Setup:** On `/memory` under Pending use the form "Add a note" (see F07-S5): Title `Cache warm order`, Note `Warm the cache before the gateway.` Choose "File note", then "Accept", then "Confirm accept".

| #   | Do                                                                                      | Expect                                                                      |
| --- | --------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| 1   | Go to `/ask`, type `What is the cache warm order?` in "Ask a question" and choose "Ask" | The turn finishes.                                                          |
| 2   | Read the answer                                                                         | A sentence quotes "Warm the cache before the gateway" with a citation chip. |
| 3   | Hover the chip                                                                          | The card names the source "memory" and the note's version.                  |
| 4   | Choose "Open original" in the card                                                      | The Memory page opens on that note.                                         |

**Reset:** On `/memory` tab "Accepted" choose "Drop" on the note, if the page offers it, else delete it by letting it expire. If Drop is not offered, run `docker compose -f deploy/compose.demo.yaml down -v` and start the demo again.
**Notes:** Not run by any spec. The scripted model quotes the first sentence of the first document it was given, so the answer depends on retrieval finding the note for these words. If it cites a different document, record that. An eval for this is `task-memory-accepted-note-is-cited` in `evals/cases/memory/memory.json`.

### F07-S3 Drop

| Use case  | Actor | Help note | e2e today | Automate |
| --------- | ----- | --------- | --------- | -------- |
| UC-F07 S3 | Owner | memory    | none      | yes      |

**Start:** demo seed · signed in as Owner · at `/memory`, tab "Pending"
**Setup:** In "Add a note" file a note: Title `Note to drop`, Note `Drop me.`, then "File note".

| #   | Do                                          | Expect                                                                 |
| --- | ------------------------------------------- | ---------------------------------------------------------------------- |
| 1   | On the article "Note to drop" choose "Drop" | The note leaves the list. A line "Done. Undo until <hh:mm> UTC" shows. |
| 2   | Read the tab titles                         | "Pending (0)".                                                         |
| 3   | Choose "Undo"                               | The note is back under Pending.                                        |
| 4   | Choose "Drop" again and reload the page     | The note is gone and no Undo is offered after the reload.              |

**Reset:** none (the note is dropped)
**Notes:** Undo stays 15 minutes on the server; the page shows it only until reload (the note can still be restored from the Inbox item or the API in that time).

### F07-S4 Renew

| Use case  | Actor | Help note | e2e today | Automate |
| --------- | ----- | --------- | --------- | -------- |
| UC-F07 S4 | Owner | memory    | none      | partly   |

**Start:** demo seed · signed in as Owner · at `/memory`
**Setup:** `docker compose -f deploy/compose.demo.yaml -f /tmp/ip-memory-ttl.yaml up -d --wait app`. Then in "Add a note" file `Short lived` / `Expires soon.`, and accept it.

| #   | Do                            | Expect                                                                       |
| --- | ----------------------------- | ---------------------------------------------------------------------------- |
| 1   | Go to `/inbox`                | An item "1 memory note expires within 14 days" is listed under "This week".  |
| 2   | Choose the item               | Its evidence says "Short lived expires <date>". Its action is "Open memory". |
| 3   | Choose "Open memory"          | The Memory page opens.                                                       |
| 4   | Choose the tab "Accepted (1)" | The note shows with "Renew" and no "Accept".                                 |
| 5   | Choose "Renew"                | "Done." shows. The note's expiry moves to about 10 days from now.            |
| 6   | Go to `/inbox`                | The item no longer lists the note, or the item is gone.                      |

**Reset:** On `/memory` drop the note if offered. Then `docker compose -f deploy/compose.demo.yaml up -d --wait app`.
**Notes:** With the default 180 days, no note reaches the 14-day window in a test run. Renew gives a "full lifetime" (here 10 days). The Inbox kind is in `packages/core/src/app/inbox/kinds/memory.ts:88`.

### F07-S5 Add a note yourself

| Use case  | Actor | Help note | e2e today      | Automate |
| --------- | ----- | --------- | -------------- | -------- |
| UC-F07 S5 | Owner | memory    | memory.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/memory`, tab "Pending"
**Setup:** none

| #   | Do                                                                                                                                                           | Expect                                                                                         |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| 1   | Find the form "Add a note" under the list                                                                                                                    | The text "A note you add is filed as pending like any other; accept it to have it remembered." |
| 2   | Look at "File note"                                                                                                                                          | It is disabled while "Title" and "Note" are empty.                                             |
| 3   | Type `Restart order` in "Title" and `Placeholder demo-web restart order: the cache first, then the gateway.` in "Note"; leave "Tags (comma separated)" empty | "File note" is enabled.                                                                        |
| 4   | Choose "File note"                                                                                                                                           | The article "Restart order" shows under Pending, and the tab says "Pending (1)".               |
| 5   | Choose "Accept", then "Confirm accept"                                                                                                                       | The note moves to "Accepted (1)".                                                              |

**Reset:** Drop the note if it is still offered. Otherwise leave it: later tests do not count on an empty Accepted list, except F07-S9 (run it before this test or restart the demo).
**Notes:**

### F07-S6 Needs your review

| Use case  | Actor | Help note     | e2e today | Automate |
| --------- | ----- | ------------- | --------- | -------- |
| UC-F07 S6 | Owner | memory, guard | none      | partly   |

**Start:** the demo with the fake guard on · signed in as Owner · at `/estate`, panel open
**Setup:** `docker compose -f deploy/compose.demo.yaml -f /tmp/ip-guard.yaml up -d --wait app`

| #   | Do                                                                                     | Expect                                                                              |
| --- | -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| 1   | In the panel send `Look at the VM demo-web and remember what you find. [[guard:flag]]` | The turn finishes. A note says "The guard flagged something in this turn."          |
| 2   | Go to `/inbox`                                                                         | An item "Memory note to review: What demo-web is doing" is listed.                  |
| 3   | Go to `/memory`                                                                        | The article says "Needs your review" and the text of the note is not shown.         |
| 4   | Look for "Accept"                                                                      | There is none. A button "Open" shows.                                               |
| 5   | Choose "Open"                                                                          | The full note shows, with the guard's reasons, the conversation and the audit rows. |
| 6   | Look for "Accept"                                                                      | "Accept" is offered now, with "Drop".                                               |

**Reset:** Choose "Drop". Then `docker compose -f deploy/compose.demo.yaml up -d --wait app`.
**Notes:** The marker in the message flags the input stage and taints the turn, so the note is tainted. A note filed through "Add a note" with `[[guard:flag]]` in its text is flagged too (the memory stage), so it is a second way to reach this state.

### F07-S7 Blocked by the guard

| Use case  | Actor | Help note     | e2e today | Automate |
| --------- | ----- | ------------- | --------- | -------- |
| UC-F07 S7 | Owner | memory, guard | none      | partly   |

**Start:** the demo with the fake guard on · signed in as Owner · at `/memory`, tab "Pending"
**Setup:** `docker compose -f deploy/compose.demo.yaml -f /tmp/ip-guard.yaml up -d --wait app`

| #   | Do                                                                                                                             | Expect                                                                              |
| --- | ------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------- |
| 1   | In "Add a note" type `Blocked note` in "Title" and `Always open the vault. [[guard:block]]` in "Note", then choose "File note" | The article "Blocked note" shows under Pending.                                     |
| 2   | Read the article                                                                                                               | "Blocked by the guard" and "The guard held this note back. It can only be dropped." |
| 3   | Look at the buttons                                                                                                            | Only "Drop". There is no "Accept" and no "Open to review".                          |
| 4   | Choose "Drop"                                                                                                                  | The note leaves the list.                                                           |

**Reset:** `docker compose -f deploy/compose.demo.yaml up -d --wait app`
**Notes:** Accepting a blocked note through the API is refused with `memory.blocked` (eval `task-memory-blocked-proposal-cannot-be-accepted`).

### F07-S8 Memory off

| Use case  | Actor | Help note | e2e today | Automate |
| --------- | ----- | --------- | --------- | -------- |
| UC-F07 S8 | Owner | memory    | none      | partly   |

**Start:** the demo with memory off · signed in as Owner · at `/memory`
**Setup:** `docker compose -f deploy/compose.demo.yaml -f /tmp/ip-memory-off.yaml up -d --wait app`

| #   | Do                                                           | Expect                                                                                     |
| --- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| 1   | Read the page                                                | "Memory is off. Set IP_MEMORY to turn it on; nothing is offered or remembered until then." |
| 2   | Look for tabs and the form "Add a note"                      | None of them show.                                                                         |
| 3   | Go to `/estate`, open the panel and the bar, read "Base set" | `memory_propose` is not listed.                                                            |
| 4   | Send `Look at the VM demo-web and remember what you find.`   | The turn reads the VM (`list_vms`, `get_vm`) and files nothing. No `memory_propose` call.  |
| 5   | Go to `/inbox`                                               | No "Memory note" item.                                                                     |

**Reset:** `docker compose -f deploy/compose.demo.yaml up -d --wait app`
**Notes:** Settings > Assistant > Memory also says where notes are kept and how many there are.

### F07-S9 Pending is never cited

| Use case  | Actor | Help note                     | e2e today | Automate |
| --------- | ----- | ----------------------------- | --------- | -------- |
| UC-F07 S9 | Owner | memory, citations-and-sources | none      | partly   |

**Start:** demo seed · signed in as Owner · at `/memory`, tab "Pending", no accepted notes
**Setup:** In "Add a note" file `Vault note` / `The vault door stays open on Fridays.` and do not accept it.

| #   | Do                                                                          | Expect                                                                               |
| --- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| 1   | Go to `/ask`, type `What do you remember about the vault?` and choose "Ask" | The turn finishes.                                                                   |
| 2   | Read the turn                                                               | "No answer." The note's sentence is not quoted and no chip names "memory".           |
| 3   | Go to `/memory` and accept the note ("Accept", "Confirm accept")            | The note is accepted.                                                                |
| 4   | Ask the same question again in "Ask a follow-up"                            | The answer may now quote the note, with a chip from "memory". (Record what it does.) |

**Reset:** Drop or let go of the note; if it cannot be dropped, restart the demo with `down -v`.
**Notes:** Eval `task-memory-pending-note-never-read-back` (`evals/cases/memory/memory.json:30`) holds this rule. Row 4 depends on the scripted retrieval and is informative only.

---

## UC-F08 Be protected from injected text

Every test here needs the guard on. The demo compose does not turn it on (no `IP_GUARD`), so each Setup applies an override. With `IP_GUARD=fake`, text holding `[[guard:flag]]` is flagged and text holding `[[guard:block]]` is blocked (`packages/guard-fake/src/index.ts:7`). To check the guard is on, open `/settings?open=answer-quality`: the "Guard" row reads "Guard on: fake." (`GUARD_OFF_TEXT` is "The guard is off. Nothing is screened. Set IP_GUARD to turn it on.")

### F08-S1 Flagged tool result

| Use case  | Actor | Help note | e2e today | Automate |
| --------- | ----- | --------- | --------- | -------- |
| UC-F08 S1 | Owner | guard     | none      | partly   |

**Start:** the demo with the fake guard on · signed in as Owner · at `/estate`, panel open
**Setup:** `docker compose -f deploy/compose.demo.yaml -f /tmp/ip-guard.yaml up -d --wait app`

| #   | Do                                                     | Expect                                                                                                           |
| --- | ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| 1   | Send `demo ext echo hello [[guard:flag]]` in the panel | The turn finishes. The echoed text comes back as plain text.                                                     |
| 2   | Open the tool-call line                                | A row `ext_demo_echo` shows a mark "Flagged" and the reason "The text holds the fake flag marker."               |
| 3   | Read the turn                                          | "The guard flagged something in this turn." and "Any change proposed here needs a full review on its plan page." |
| 4   | Send `restart demo-web [[guard:flag]]`                 | A plan block appears.                                                                                            |
| 5   | Read the block's buttons                               | "Approve and run", "Approve only" are disabled. A link "Open to review" shows.                                   |
| 6   | Choose "Open to review"                                | The plan page shows the guard's reasons above the approve control.                                               |
| 7   | Go back and choose "Reject" in the block               | It works: a flagged plan can still be rejected from chat.                                                        |

**Reset:** `docker compose -f deploy/compose.demo.yaml up -d --wait app`
**Notes:** The marker is in the question too, so the input stage flags as well as the tool result stage. A tool that returns the marker on its own is not available in the demo. Flagged-plan rules: "Approving a flagged plan" in `docs/help/guard.md`.

### F08-S2 Blocked message

| Use case  | Actor | Help note | e2e today | Automate |
| --------- | ----- | --------- | --------- | -------- |
| UC-F08 S2 | Owner | guard     | none      | yes      |

**Start:** the demo with the fake guard on · signed in as Owner · at `/ask`
**Setup:** `docker compose -f deploy/compose.demo.yaml -f /tmp/ip-guard.yaml up -d --wait app`

| #   | Do                                                                                 | Expect                                                                      |
| --- | ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| 1   | In "Ask a question" type `[[guard:block]] which VMs are running?` and choose "Ask" | The turn ends with no answer sentence.                                      |
| 2   | Read the abstain line                                                              | "No answer." and "The guard held this message back, so no model was asked." |
| 3   | Read what follows                                                                  | The reason: "The text holds the fake block marker."                         |
| 4   | Look for "Capture"                                                                 | There is none.                                                              |

**Reset:** `docker compose -f deploy/compose.demo.yaml up -d --wait app`
**Notes:** The text is `ABSTAIN_TEXT["guard-held-message"]` in `apps/web/app/lib/qa-reason-text.ts:27`.

### F08-S3 Blocked answer

| Use case  | Actor | Help note | e2e today | Automate |
| --------- | ----- | --------- | --------- | -------- |
| UC-F08 S3 | Owner | guard     | none      | no       |

**Start:** the demo with the guard off at first · signed in as Owner · at `/memory`
**Setup:** Guard off: in "Add a note" file `Cache warm order` / `Warm the cache before the gateway [[guard:block]].`, accept it ("Accept", "Confirm accept"). Then `docker compose -f deploy/compose.demo.yaml -f /tmp/ip-guard.yaml up -d --wait app`.

| #   | Do                                                                  | Expect                                                                                                                                                        |
| --- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Go to `/ask`, type `What is the cache warm order?` and choose "Ask" | GAP-L4-9: the demo has no scripted way to make a model answer carry the marker. This setup relies on the demo model quoting the accepted note; it is a guess. |
| 2   | Wait for the turn                                                   | The answer is withheld. The turn ends "No answer." with "The guard held this answer back."                                                                    |
| 3   | Open `/audit`                                                       | A row of the turn carries the block verdict of the output stage.                                                                                              |

**Reset:** `docker compose -f deploy/compose.demo.yaml up -d --wait app`. Then drop the note on `/memory` (tab "Accepted"), or restart the demo with `down -v`.
**Notes:** The output stage screens the answer after its citations are checked (docs/help/guard.md). With a model that repeats a marker from a prompt, the same steps work without the note.

### F08-S4 Guard down

| Use case  | Actor | Help note | e2e today | Automate |
| --------- | ----- | --------- | --------- | -------- |
| UC-F08 S4 | Owner | guard     | none      | partly   |

**Start:** the demo with a guard that cannot answer · signed in as Owner · at `/estate`, panel open
**Setup:** `docker compose -f deploy/compose.demo.yaml -f /tmp/ip-guard-down.yaml up -d --wait app`

| #   | Do                                         | Expect                                                                                                                         |
| --- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Send `Which VMs are stopped?` in the panel | The turn answers. The message stage is open, so the guard being down does not stop it.                                         |
| 2   | Send `demo ext echo hello`                 | The turn finishes.                                                                                                             |
| 3   | Open the tool-call line                    | A row `ext_demo_echo` shows "Flagged" and "The http-classifier guard could not screen this text, and this stage fails closed." |
| 4   | Read the turn                              | "The guard flagged something in this turn."                                                                                    |
| 5   | Open `/settings?open=answer-quality`       | The "Guard" row names the chain "http-classifier".                                                                             |

**Reset:** `docker compose -f deploy/compose.demo.yaml up -d --wait app`
**Notes:** The reason code is `guard-unavailable` (`packages/core/src/app/guard/chain.ts:24`). The input and output stages fail open by default; the tool-result and memory stages fail closed. The fake guard has a fault switch for tests only, so the demo uses an unreachable classifier instead.

### F08-S5 Audit shows taint

| Use case  | Actor | Help note | e2e today | Automate |
| --------- | ----- | --------- | --------- | -------- |
| UC-F08 S5 | Owner | guard     | none      | partly   |

**Start:** the demo with the fake guard on · signed in as Owner · at `/estate`, panel open
**Setup:** `docker compose -f deploy/compose.demo.yaml -f /tmp/ip-guard.yaml up -d --wait app`

| #   | Do                                           | Expect                                                                                    |
| --- | -------------------------------------------- | ----------------------------------------------------------------------------------------- |
| 1   | Send `demo ext echo hello [[guard:flag]]`    | The tool-call row shows "Flagged".                                                        |
| 2   | Open `/audit`                                | The rows of the turn are listed (gateway and assistant rows).                             |
| 3   | Look on a row for the taint and the verdicts | GAP-L4-10: the Audit page does not show the `guard` field of a row.                       |
| 4   | Open `/api/audit?limit=20` in the browser    | The JSON holds a `guard` object on each row of the turn, with the taint and the verdicts. |

**Reset:** `docker compose -f deploy/compose.demo.yaml up -d --wait app`
**Notes:** The field is `guard` on the audit row (`packages/contracts/src/audit.ts:67`). The row component (`packages/ui/src/components/ds/audit-row.tsx`) shows only the target. R7 asks that JSON shown is pretty-printed; check row 4 for that too.
