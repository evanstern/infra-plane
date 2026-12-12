# DNS records from the repository

infra-plane keeps the local DNS records of your DNS server in git and pushes them through the same
gate as every other change: a plan, an approval by an operator, an apply. The plan shows a table of
the records to add, change and remove; apply writes exactly that table, reads the records back, and
says whether they match. The result is a **DNS records** tab on the service page of the DNS server,
a `network.out-of-sync` Inbox item when the server differs from the repository, and a
`network.synced` event on the Timeline. The design is `specs/074-routes-and-dns/` and
[ADR-0062](adr/0062-proxy-routes-and-dns-ports.md). Proxy routes have their own page:
[`proxy-routes.md`](proxy-routes.md), which also describes the network file and the declarations
file in full.

**Nothing is written without an operator.** An agent or the assistant can plan a sync (`plan_change`
with `dns.sync` and `params: {"dns": "<id>"}`); only an operator approves and applies it.
**Only records infra-plane manages are ever changed or removed.** Every other record on the server
is listed as `unmanaged` and never touched.

This page is written to be followed step by step, by a person or by an AI setup flow. Every host
name and address below is a placeholder (`example.internal`, `192.0.2.x`): replace them with your
own, and keep real names out of any public repository.

## Concepts

- A **record** is declared in the declarations file by `name`, `dns` (the DNS instance id), `type`
  (`A`, `AAAA` or `CNAME`), `value`, and optional `adopt`.
- A **DNS instance** is one configured DNS server (an `id`, an adapter and its keys), mapped to a
  catalog service by `service`, which is where its DNS records tab appears.
- The **managed set** is the list of records infra-plane created or adopted on an instance, kept in
  a `dns-managed` record. The server has no owner tag on a record, so this list is what says which
  records are infra-plane's.
- A record has a **state**:

| State       | Meaning                                                                                                                                                                 |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `in-sync`   | The server holds the declared value.                                                                                                                                    |
| `changed`   | A managed record (or an adopted one) holds a different value; a sync changes it.                                                                                        |
| `missing`   | Declared, not on the server; a sync adds it.                                                                                                                            |
| `extra`     | On the server, managed by infra-plane, no longer declared; a sync removes it.                                                                                           |
| `unmanaged` | On the server, not managed, not declared. Listed, never touched.                                                                                                        |
| `conflict`  | Declared, but a record of the same name and type exists with another value and infra-plane does not manage it. A sync refuses until the declaration sets `adopt: true`. |
| `unknown`   | The instance could not be read; the row shows the error word.                                                                                                           |

- An instance that fails to read shows one **error word**: `unreachable`, `auth`, `timeout`,
  `refused`, `conflict` or `unparseable`. No plan can be made while it fails.

## Turn it on

| Variable          | Meaning                                                                                                                                                        |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `IP_NETWORK_FILE` | Path of the network file (see [`proxy-routes.md`](proxy-routes.md#the-network-file)). Start-up is refused, naming the key and this page, when it is not valid. |
| `IP_NETWORK`      | `fake`. Demo only: a fake proxy and a fake DNS server with seeded differences. Refused when `NODE_ENV=production` or when `IP_NETWORK_FILE` is set.            |

With neither set the feature is absent: `GET /api/network/records` answers no rows, no service page
has a DNS records tab, `list_dns_records` is not offered, and a `dns.sync` plan is refused as
unsupported.

## The `dns` list of the network file

```json
{
  "declarations": "/srv/iac/network.yaml",
  "dns": [
    {
      "id": "lan",
      "adapter": "pihole",
      "service": "dns",
      "url": "https://pihole.example.internal",
      "passwordEnv": "PIHOLE_APP_PASSWORD",
      "caFile": "/etc/infra-plane/pihole-ca.pem"
    }
  ]
}
```

| Key            | Required                        | Meaning                                                                                               |
| -------------- | ------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `id`           | yes                             | The instance id: lower-case letters, digits, `.`, `_`, `-`. Records name it in `dns`.                 |
| `adapter`      | yes                             | `pihole` or `fake`.                                                                                   |
| `service`      | no                              | The catalog service whose page gets the DNS records tab.                                              |
| `url`          | `pihole`                        | The Pi-hole base URL, `http` or `https`.                                                              |
| `passwordEnv`  | `pihole`, unless `passwordFile` | The name of the environment variable that holds the Pi-hole app password. It must be set at start-up. |
| `passwordFile` | `pihole`, unless `passwordEnv`  | A file that holds the app password (a trailing newline is dropped). Set exactly one of the two.       |
| `caFile`       | no                              | A PEM file with the CA that signed the Pi-hole's certificate, for an `https` URL with a private CA.   |

The file holds no password: it names where the password is. The password is read when a session
opens, sent only to the Pi-hole's login endpoint, and never logged, stored, returned or shown.

## The declarations

```yaml
records:
  - name: shop.example.internal
    dns: lan
    type: A
    value: 192.0.2.30
  - name: www.example.internal
    dns: lan
    type: CNAME
    value: shop.example.internal
  - name: nas.example.internal
    dns: lan
    type: A
    value: 192.0.2.40
    adopt: true # take over a record that already exists on the server
```

| Key     | Required     | Meaning                                                                                                                       |
| ------- | ------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| `name`  | yes          | A DNS name.                                                                                                                   |
| `dns`   | yes          | The `id` of a DNS instance in the network file.                                                                               |
| `type`  | yes          | `A`, `AAAA` or `CNAME`.                                                                                                       |
| `value` | yes          | An address, or the target name of a CNAME.                                                                                    |
| `adopt` | no (`false`) | `true` lets a sync change a record that exists but that infra-plane did not create. Without it such a record is a `conflict`. |

## Pi-hole (`pihole`)

**What it does.** Uses the Pi-hole v6 REST API. It logs in with an **app password** (Pi-hole,
Settings, Web interface / API, Configure app password) to get a session id, sends it as `X-FTL-SID`
and closes the session after each call. Local DNS records are `dns.hosts` entries (`A` and `AAAA`);
CNAME records are `dns.cnameRecords`. An entry that holds several names is listed but never edited.
The field shapes follow the v6 documentation and are parsed in one module; a live check against your
server is the verify step below.

**Setup.**

1. Create an app password on the Pi-hole and keep it out of the repository.
2. Put it in an environment variable of the infra-plane container (`PIHOLE_APP_PASSWORD` above) or in
   a file mounted read-only (`passwordFile`).
3. Add the `dns` entry to the network file and set `IP_NETWORK_FILE`.
4. For a Pi-hole on `https` with a private CA, set `caFile`.

**Verify.**

1. Start infra-plane. A missing password variable or a wrong key stops start-up and names the key
   and this page.
2. Open the service page named by `service`. The **DNS records** tab lists each declared record as
   `in-sync`, `missing`, `changed` or `conflict`, and every other record of the server as
   `unmanaged`. If the instance fails, it shows its error word: `auth` for a rejected password,
   `unreachable` for a wrong URL or a server that is down, `unparseable` for an answer in a shape
   this adapter does not read.
3. Press **Plan sync**. The plan page shows a **DNS records** table with Add, Change and Remove
   rows. Approve and apply it as the operator.
4. The tab then shows the declared records `in-sync` and the unmanaged ones as before. On the
   Pi-hole, `dig +short shop.example.internal @<pihole address>` answers the declared value.
5. The Timeline shows `network.synced`.

## The fake adapter

`"adapter": "fake"` is for the demo and tests only: an in-memory zone that shows one missing, one
in-sync and one unmanaged record against the demo declarations. It is refused when
`NODE_ENV=production`. `IP_NETWORK=fake` sets it up without a file.

## Plan and apply

- **Plan.** Reads the declarations and the server's records, and refuses with `dns.up_to_date` when
  nothing differs, or when the only difference is a `conflict` (the message names the record and
  says to set `adopt: true`).
- **Apply.** Re-reads the records and refuses when they changed since the plan. It writes exactly
  the previewed rows, adds the records it created or adopted to the managed set, then reads the
  records back. A partial failure is reported per record; the plan ends `failed` with the list.
- Every apply is a stored `network-sync` record and a Timeline event. No credential appears in a
  plan, a record, a log, an API answer or the UI.
