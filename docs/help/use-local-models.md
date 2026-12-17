---

name: use-local-models
title: Use local models
description: How to point infra-plane at models you host, choose a model for each job, keep model calls on your network and check that the citation judge is good enough.
kind: task
page: /settings
related: [settings, citations-and-sources, assistant]
---

# Use local models

The models are set in a file the deployment reads (`IP_LLM_FILE`, see `docs/models.md`). In the app
you check them and adjust them.

## Steps

1. Open [[settings]], choose the Assistant tab and open "Models".
2. Under "Providers", choose "Add provider" to name a server you host, such as one running Ollama,
   and give its address. Name a key by its environment variable, never the key itself. Choose
   "Save provider".
3. Choose "Test" on the provider's line. "Answered" means it replied. Its address, key, tool calling
   and where it sits (on or off your network) are in "Edit", with "Remove".
4. Under "Roles", choose "Edit" on a job (answer, judge, tools or draft), pick a provider and a
   model, and choose "Save role".
5. Under Answer quality, choose "Run judge check". It runs the judge over known claim and excerpt
   pairs and shows how often it catches an unsupported claim and how often it accepts a supported
   one. If you see "Judge below the quality bar", pick a stronger judge model: a weak judge marks
   answers wrongly, and the app uses it anyway.
6. To keep model calls on your network, turn on "Local only". Each provider must then be on a
   private address, and a provider that is not is refused by name.

"Sends data off the local network" lists every integration that sends data away. "Local only"
covers the models, not those. A role marked "file" comes from the deployment's file; "Use the
file's choice" drops your change. If the model cannot use tools, the assistant says "Tools not
available" and answers from what it retrieves. See [[citations-and-sources]] for what the judge
checks.
