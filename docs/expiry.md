# Expiry watch: certificates, domains, VPN node keys and tunnels

infra-plane tells you what expires next, ahead of time (ADR-0044). It reads TLS certificates from
the servers that present them, domain registrations from the registry (RDAP) and VPN node keys from
your VPN provider, and it watches whether each VPN tunnel is up. It only warns: renewing is done
where the thing is issued, except for a certificate you declare a renewal entry for, which an
operator can renew through an approved plan (`docs/cert-renewal.md`, spec 111). The design is
`specs/065-expiry-watch/`.

What you get once it is configured:

- the **Expiry report**, `/estate/reports/expiry`: certificates, domains and keys soonest first,
  with days left, state (`valid`, `expiring`, `expired`), source, the entity they sit on and when
  they were last read; tunnels with their state (`up`, `down`);
- Inbox items: `expiry.upcoming` ("When you can", inside the notice window), `expiry.expiring`
  ("This week", inside the soon window), `expiry.expired` and `tunnel.down` ("Cannot wait"). One
  item per subject; its kind moves as time passes. None has a write action of its own; an
  expiring or expired certificate that a renewal entry covers offers **Renew**, which opens a plan
  for an operator to approve (`docs/cert-renewal.md`);
- a push through your alert routes (`docs/alerts.md`) when an item enters its soon window, once
  more when it expires, and when a tunnel goes down; a renewal clears them;
- the read operation `list_expiry` for agents, and the operator-only `expiry_windows_set`;
- the notice windows, set in the file and overridable in the app (Settings, Expiry).

Without configuration the feature is absent: the routes answer `configured: false` and the pages
show nothing.

Everything below uses placeholders; replace them in deployment configuration, never in this
repository. Development and tests use the fake (`IP_EXPIRY=fake`), local test servers and recorded
fixtures only; nothing in CI contacts a real host, registry or tailnet.

## The deployment file

Set `IP_EXPIRY_FILE` to the path of a JSON file. (JSON is YAML 1.2, so the same file is valid YAML;
no YAML parser is a dependency of this repository, so write it as JSON.) A problem names the file,
the entry and the rule, and points here; it never contains a credential.

```json
{
  "sources": [
    {
      "adapter": "tls",
      "name": "web",
      "targets": [{ "host": "wiki.example.internal", "entity": "vm:9001" }]
    },
    { "adapter": "rdap", "name": "domains", "domains": [{ "domain": "example.net" }] },
    {
      "adapter": "tailscale",
      "name": "tailnet",
      "tailnet": "tail-example.ts.net",
      "apiKeyEnv": "IP_TAILSCALE_API_KEY"
    }
  ],
  "windows": { "domain": { "noticeDays": 60 } },
  "tunnelDownAfterMinutes": 30,
  "collectEvery": "6h"
}
```

| Key                      | Default | Meaning                                                                                                  |
| ------------------------ | ------- | -------------------------------------------------------------------------------------------------------- |
| `sources`                | none    | One entry per source instance; at least one. `name` is lower case letters, digits and dashes, unique.    |
| `windows`                | `{}`    | Per kind (`certificate`, `domain`, `vpn-key`): `noticeDays` (default 30) and `soonDays` (default 7).     |
| `tunnelDownAfterMinutes` | `30`    | A tunnel that is offline is `down` once it was last seen longer ago than this.                           |
| `collectEvery`           | `6h`    | How often the `expiry.collect` schedule runs. Seeded once on first start; edit it under Schedules later. |

Several sources, and several of the same adapter, run together. Two sources that report the same
subject are both listed, each with its source. A source that cannot be read keeps its last items,
marked stale with the reason (`unreachable`, `timeout`, `forbidden`, `not-found`, `invalid`,
`unsupported`); the other sources are not affected.

Placement: an item or tunnel sits on an estate entity when its entry names one
(`"entity": "vm:9001"` or `"service:<name>"`), or when a Tailscale device's host name matches a VM
name exactly. Otherwise it is unplaced and shows on the report only.

### Windows

`noticeDays` is how long before `notAfter` an item becomes `expiring` and appears in the Inbox
("When you can"). `soonDays` is how long before it moves to "This week" and a push goes out. `soonDays`
must not be more than `noticeDays`. The file is the baseline; Settings, Expiry overrides single
fields in the app as one audited record, shows the file value beside it, and clearing it falls back
to the file. Only an operator can change it.

### Pushes

The pushes use your alert routes, so alerts must be configured (`IP_ALERTS_FILE`, `docs/alerts.md`).
Each item has a `soon` and an `expired` check, each tunnel a `down` check; each is its own alert
group, so each sends one push. A route's `repeatAfter` still repeats an alert that stays open; set
it long if you want exactly one push per threshold.

## Adapter: `tls`

Connects to each `host:port` with SNI set to the host, reads the certificate chain the server
presents and reports the **soonest `notAfter` in the chain**, saying which certificate it is (an
intermediate that expires before the leaf counts). It sends no request body, does not judge trust
(an expired or untrusted certificate is exactly what it exists to read) and never reads a private key.

Keys, per source:

| Key         | Default | Meaning                                                                    |
| ----------- | ------- | -------------------------------------------------------------------------- |
| `adapter`   |         | `"tls"`.                                                                   |
| `name`      |         | The source's name.                                                         |
| `targets`   | `[]`    | At least one: `{ "host", "port" (443), "entity" (optional) }`.             |
| `timeoutMs` | `5000`  | Per probe.                                                                 |
| `discover`  | `[]`    | Reserved (`catalog`, `health`); refused for now. List the targets by hand. |

Copy-paste example:

```json
{
  "adapter": "tls",
  "name": "web",
  "targets": [
    { "host": "wiki.example.internal", "entity": "vm:9001" },
    { "host": "git.example.internal", "port": 8443, "entity": "service:git" }
  ],
  "timeoutMs": 5000
}
```

How to verify: run `expiry.collect` once (Settings, Schedules, "Collect expiry readings", Run now),
then open the Expiry report; each target shows a certificate row with days left. From a shell on the
infra-plane host, `openssl s_client -connect wiki.example.internal:443 -servername wiki.example.internal`
piped to `openssl x509 -noout -enddate` prints the date the report should show. A target the report
marks `unreachable` or `timeout` is a network problem from infra-plane's host, not a certificate one.

## Adapter: `rdap`

Reads a domain's `expiration` event over RDAP (HTTPS JSON). The registry's RDAP base is found through
the IANA bootstrap file (RFC 9224) unless a domain names its own `rdapUrl`. No WHOIS. A registry with
no RDAP service is reported as `unsupported`; an unknown domain as `not-found`.

Keys, per source:

| Key            | Default                               | Meaning                                                                  |
| -------------- | ------------------------------------- | ------------------------------------------------------------------------ |
| `adapter`      |                                       | `"rdap"`.                                                                |
| `name`         |                                       | The source's name.                                                       |
| `domains`      | `[]`                                  | At least one: `{ "domain", "entity" (optional), "rdapUrl" (optional) }`. |
| `bootstrapUrl` | `https://data.iana.org/rdap/dns.json` | Where the bootstrap file is read from.                                   |
| `timeoutMs`    | `10000`                               | Per request.                                                             |

Copy-paste example:

```json
{
  "adapter": "rdap",
  "name": "domains",
  "domains": [
    { "domain": "example.net", "entity": "service:website" },
    { "domain": "example.org", "rdapUrl": "https://rdap.registry.example/v1" }
  ]
}
```

How to verify: after a run, the report lists each domain with the registration expiry. Compare with
`curl -s https://rdap.org/domain/example.net` (any RDAP client works): the `events` entry whose
`eventAction` is `expiration` is the date shown. If a domain shows `unsupported`, its registry has no
RDAP base in the bootstrap file; give the domain an `rdapUrl` if you know one, otherwise it is not
readable.

## Adapter: `tailscale`

Reads `GET /api/v2/tailnet/{tailnet}/devices` with a read-only API key. A device with key expiry on
becomes a `vpn-key` item (its `expires`); every device becomes a tunnel (`connectedToControl` and
`lastSeen`). A device with key expiry disabled has no item and is still watched as a tunnel. A device
whose host name equals a VM name exactly is placed on that VM.

Keys, per source:

| Key         | Default                     | Meaning                                                             |
| ----------- | --------------------------- | ------------------------------------------------------------------- |
| `adapter`   |                             | `"tailscale"`.                                                      |
| `name`      |                             | The source's name.                                                  |
| `tailnet`   |                             | The tailnet name (`tail-example.ts.net`), or `-` for the key's own. |
| `apiKeyEnv` |                             | The environment variable that holds the API key. Must be set.       |
| `baseUrl`   | `https://api.tailscale.com` | Override for a compatible server.                                   |
| `timeoutMs` | `10000`                     | Per request.                                                        |

Create the key in the Tailscale admin console with read access to devices only, and put it in the
environment variable (a secret file or your secret manager), never in the JSON.

Copy-paste example:

```json
{
  "adapter": "tailscale",
  "name": "tailnet",
  "tailnet": "tail-example.ts.net",
  "apiKeyEnv": "IP_TAILSCALE_API_KEY"
}
```

How to verify: after a run, the report lists one key row per device with key expiry on and the
tunnels with `up` or `down`. `forbidden` on the source means the key was refused (expired, revoked or
not allowed to read devices); `not-found` means the tailnet name is wrong. Compare a device's expiry
with the Machines page of the admin console.

## The demo source

`IP_EXPIRY=fake` configures one source, `demo`, with four certificates (expired, inside the soon
window, inside the notice window, valid), a domain, a VPN key and two tunnels (one not seen for 45
minutes), collected every five minutes. `IP_EXPIRY_CONTROL_PORT` (9507 in `deploy/compose.demo.yaml`)
opens a control port:

```sh
# Make 10 days pass for the source (every date moves 10 days closer).
curl -X POST localhost:9507/expiry/demo/advance -d '{"days": 10}'
# Renew one item (the id is URL-encoded).
curl -X POST 'localhost:9507/expiry/demo/items/demo%3Acertificate%3Awiki.example.internal%3A443' \
  -d '{"notAfter": "2027-06-01T00:00:00Z"}'
# Bring a tunnel back.
curl -X POST 'localhost:9507/expiry/demo/tunnels/demo%3Atunnel%3Alaptop-example' \
  -d '{"online": true, "lastSeen": "now"}'
# Make the source fail every read, then restore it.
curl -X POST localhost:9507/expiry/demo/unreachable
curl -X DELETE localhost:9507/expiry/demo/unreachable
```

The next `expiry.collect` run (or "Run now" on its schedule) picks the change up.

## Operations and API

| Surface                                 | What it does                                                                         |
| --------------------------------------- | ------------------------------------------------------------------------------------ |
| `GET /api/expiry`                       | The report: items, tunnels, source statuses, windows in force.                       |
| `GET /api/expiry/windows`               | Effective windows, the file baseline, the app's overrides and where each comes from. |
| `PUT /api/expiry/windows`               | Sets the app's overrides (operator only); `{ "expectedVersion", "windows" }`.        |
| `list_expiry` (read, agents)            | The report with filters `kind`, `entity` and `withinDays`.                           |
| `expiry_windows_set` (record, operator) | The same write, with a preview and an inverse.                                       |
| `expiry.collect` (job kind, read)       | Reads every source and stores one reading; the last 30 are kept.                     |
