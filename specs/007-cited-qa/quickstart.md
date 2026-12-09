# Quickstart: Cited Q&A over knowledge sources

This walk proves the slice end to end with fakes, then with real services. The Playwright suite
runs the fake walk in both themes.

## 1. Fake walk (no external services)

1. Start the demo stack: `docker compose -f deploy/compose.demo.yaml up --build`. It sets
   `IP_LLM_KIND=fake` and `IP_FAKE_SOURCE=true`. That adds a scripted document source named
   `docs` next to the live source over the fake hypervisor. The `docs` control port is
   `127.0.0.1:9501`.
2. Sign in as the fake operator and open **Ask**.
3. Ask "Which VMs are running on node-a, and where is the backup runbook?".
   - Sentences appear one at a time.
   - Each claim carries a chip. Chips show **checking**, then **supported** within 60 seconds.
   - One chip cites live state and shows "as of <time>".
4. Hover a document chip. Check the snippet, source, version, last-updated time and link.
5. Ask a follow-up: "Is that runbook current?". Check that the answer may cite the earlier
   handle and that new handles continue the numbering.
6. Advance the fake source's version for the runbook (`pnpm demo:qa bump-version runbook`).
   Reopen the conversation and check the stale badge names both versions.
7. Ask "What is the warranty on the coffee machine?". Check the reply abstains and lists the
   sources searched.
8. Make the fake document source slow (`pnpm demo:qa slow docs`). Ask again and
   check the answer names the source that timed out. Restore it with `pnpm demo:qa up docs`.
9. Open **Conversations**. Check both conversations, every turn, and each citation's final state.
10. Create an agent key on the **Agent keys** page. Run `IP_AGENT_KEY=<key> pnpm demo:mcp ask_question '{"question":"Which VMs are stopped?"}'`. Check the tool result has markers,
    citations and ids, and that the audit log shows `qa.ask` for the agent key.

## 2. Real run (operator checkpoint OC-2)

Set the gateway and Akashic variables from [research.md](research.md#r12--configuration) in the
deployment's environment, never in tracked files. Repeat steps 3–5 and 9 against the real
services. Record the result on TASK-13 with the served model names and any wire-format surprises.
