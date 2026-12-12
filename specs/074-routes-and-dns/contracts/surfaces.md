# Surfaces

- `GET /api/network/routes?proxy=` → rows + sources; `GET /api/network/records?dns=` → rows.
- `POST /api/plans` with `action: route.sync` (`params.proxy`) or `dns.sync` (`params.dns`).
- Plan previews: `route-diff` (per file unified diff), `record-table` (add/change/remove rows).
- Operations: `list_routes`, `list_dns_records` (read); `plan_change` gains the two actions.
  Apply stays operator-only.
- Inbox: `network.out-of-sync` (group this-week) per instance with any changed/missing/extra row.
- Timeline: `network.synced`, `network.sync-failed`.
- Job kind `network.read` (effect `read`) refreshes instance state on a schedule.
- Config: `IP_NETWORK_FILE` (JSON: `declarations`, `proxies[]`, `dns[]`), `IP_NETWORK=fake`.
