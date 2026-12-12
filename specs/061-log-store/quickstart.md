# Quickstart: logs (demo, `IP_LOGS=fake`)

1. Start the demo with `IP_LOGS=fake` (and the fake LLM): the fake store holds two days of lines
   on the demo stacks and VMs.
2. Open `/estate/reports/logs`, pick a demo stack and the term `error`: matching lines and the
   count chart show; the native query box shows the compiled text.
3. Type "errors from the shop stack in the last hour" and press Draft: the fields fill; no lines
   change until Run; press Run: the lines match the fields.
4. Open the "New since yesterday" tab: the demo's new pattern and its rising pattern are listed.
5. A demo VM page has a Logs tab reading the store; a stack's Logs tab toggles to "Live from the
   runtime".
6. Settings shows the Logs row with the fake adapter.
