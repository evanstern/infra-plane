---

name: export-audit-spans
title: Export the audit log as spans
description: How to download the audit log as OpenTelemetry spans from the Audit page, or push it to a collector from Settings, and check that it works.
kind: task
page: /settings
related: [settings, plans-and-approval, timeline]
---

# Export the audit log as spans

Every tool call, change and decision is in the audit log. It can be exported as OpenTelemetry
spans, one per audit row. Each span names its row's number and hash, so it can be checked against
the log. No prompt or answer text is exported.

## Download a range

1. Open the Audit page and set the filters you want, then choose "Apply".
2. Choose "Export spans".

The file holds at most 10,000 rows. If the range was longer, the page says how many rows were
exported and the limit, and the newest rows are kept.

## Push to a collector

1. Open [[settings]], choose the "Alerts and audit" tab and open "Audit export".
2. Choose "Set up audit export".
3. Fill in "Endpoint" with your collector's address.
4. Choose "Add header" for a token. Give the "Header name", the "Variable name" that holds the
   value, and any "Text before", such as Bearer. The value itself is never typed here.
5. Choose "Save audit export".

If your deployment has an audit export file, its values are the starting point and you only change
what differs. "Reset to file values" returns to them. "Turn push off" stops the push and keeps the
settings.

## Check that it works

The "Audit export" section shows the last push and any error. A first push starts after the newest
row, so nothing is sent until something new is done, unless the setting to start at the oldest row
is on. A trace is held for a couple of minutes so an assistant turn goes as one trace.

The deployer's guide, with collector examples, is `docs/audit-export.md`.
