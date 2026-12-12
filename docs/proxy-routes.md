# Proxy routes from the repository

infra-plane keeps your reverse proxy's routes in git and pushes them through the same gate as every
other change: a plan, an approval by an operator, an apply. The plan shows a diff of the route files
that will change; apply writes exactly that diff, reads the files back, and says whether they match.
The result is a **Routes** tab on the service page of the proxy, a `network.out-of-sync` Inbox item
when the proxy differs from the repository, and a `network.synced` event on the Timeline. The design
is `specs/074-routes-and-dns/` and [ADR-0062](adr/0062-proxy-routes-and-dns-ports.md).

**Nothing is written without an operator.** An agent or the assistant can plan a sync
(`plan_change` with `route.sync` and `params: {"proxy": "<id>"}`); only an operator approves and
applies it. infra-plane writes only the files it owns (see below) and never changes Traefik's own
configuration.

This page is written to be followed step by step, by a person or by an AI setup flow. Each adapter
has the same four parts: what it does, every config key, a copy-paste example, and how to verify.
Every host name, path and address below is a placeholder (`example.internal`, `192.0.2.x`): replace
them with your own, and keep real names out of any public repository. DNS records have their own
page: [`dns-records.md`](dns-records.md).

## Concepts

- The **declarations file** is a file in your repository, YAML or JSON, that lists `routes[]` (and
  `records[]`, see the DNS page). It is read from the checkout the deployment keeps fresh, at the
  path given by `declarations` in the network file. The revision shown on the plan is the commit of
  that checkout, else a hash of the file.
- A **route** has a `name`, the `proxy` instance it belongs to, the `hosts` it answers, an optional
  `path` prefix, a `target`, and optional `entryPoints`, `middlewares` and `tls`.
- A **proxy instance** is one configured reverse proxy (an `id`, an adapter, and the adapter's
  keys). Several can be configured. Each is mapped to a catalog service by `service`, which is
  where its Routes tab appears.
- A route has a **state**: `in-sync`, `changed` (the live file differs), `missing` (declared, not
  live), `extra` (live and owned by infra-plane, not declared), `unresolved` (its target cannot be
  turned into an address; the row says why) or `unknown` (the instance could not be read).
- An instance that fails to read shows one **error word**: `unreachable`, `auth`, `timeout`,
  `refused`, `conflict` or `unparseable`. No plan can be made while it fails.

## Turn it on

Set one of these in the deployment's environment:

| Variable          | Meaning                                                                                                                                             |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `IP_NETWORK_FILE` | Path of the network file described below. Start-up is refused, naming the key and this page, when the file is not valid.                            |
| `IP_NETWORK`      | `fake`. Demo only: a fake proxy and a fake DNS server with seeded differences. Refused when `NODE_ENV=production` or when `IP_NETWORK_FILE` is set. |

With neither set the feature is absent: `GET /api/network/routes` answers no rows and no sources, no
service page has a Routes tab, `list_routes` is not offered, and a `route.sync` plan is refused as
unsupported.

## The network file

`IP_NETWORK_FILE` names a JSON file of this shape. A key that is not listed here is an error, so a
misspelling is caught at start-up and not ignored. No key holds a secret.

```json
{
  "declarations": "/srv/iac/network.yaml",
  "proxies": [
    {
      "id": "edge",
      "adapter": "traefik-file",
      "service": "proxy",
      "dir": "/srv/traefik/dynamic",
      "transport": "local"
    }
  ],
  "dns": []
}
```

| Key            | Required | Meaning                                                                                      |
| -------------- | -------- | -------------------------------------------------------------------------------------------- |
| `declarations` | yes      | Path of the declarations file (YAML or JSON) inside the checkout the deployment keeps fresh. |
| `proxies`      | no       | A list of proxy instances. Default: none.                                                    |
| `dns`          | no       | A list of DNS instances; see [`dns-records.md`](dns-records.md). Default: none.              |

At least one proxy or one DNS instance is required. A proxy instance has these keys; a key set on
an adapter that does not use it is an error.

| Key         | Required         | Meaning                                                                                 |
| ----------- | ---------------- | --------------------------------------------------------------------------------------- |
| `id`        | yes              | The instance id: lower-case letters, digits, `.`, `_`, `-`. Routes name it in `proxy`.  |
| `adapter`   | yes              | `traefik-file` or `fake`.                                                               |
| `service`   | no               | The catalog service whose page gets the Routes tab. Without it the instance has no tab. |
| `dir`       | `traefik-file`   | The directory Traefik's file provider watches. Absolute for the `ssh` transport.        |
| `transport` | no (`local`)     | `local` (a directory mounted into infra-plane) or `ssh` (SFTP to the proxy's host).     |
| `host`      | `transport: ssh` | A host-access entity: set up in Settings → Host access, or a target of the hosts file.  |
| `prefix`    | no (`ip-`)       | The file name prefix of the files infra-plane owns: lower-case letters, digits and `-`. |

## The declarations file

```yaml
routes:
  - name: shop
    proxy: edge
    hosts: [shop.example.internal]
    target: service:shop # or a URL, or stack:<host>/<stack>
    port: 8080
    entryPoints: [websecure]
    middlewares: [auth]
    tls: true # or a certificate resolver name
  - name: docs
    proxy: edge
    hosts: [docs.example.internal]
    path: /guide
    target: http://192.0.2.22:80
```

| Key           | Required                | Meaning                                                                                                                                            |
| ------------- | ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`        | yes                     | Lower-case letters, digits and `-`. It names the file, so two routes with the same name (or that render to the same file) refuse the declarations. |
| `proxy`       | yes                     | The `id` of a proxy instance in the network file.                                                                                                  |
| `hosts`       | yes                     | One or more host names. A leading `*.` matches any one label.                                                                                      |
| `path`        | no                      | A path prefix that starts with `/`.                                                                                                                |
| `target`      | yes                     | A `http(s)` URL (no credentials), `service:<catalog name>` or `stack:<host>/<stack>`.                                                              |
| `port`        | for `service:`/`stack:` | The port the workload listens on. The runtime does not publish it, so it is declared here. The address comes from the service's placement.         |
| `entryPoints` | no                      | Traefik entry point names.                                                                                                                         |
| `middlewares` | no                      | Middleware names only. Define them in your own Traefik configuration; infra-plane only references them.                                            |
| `tls`         | no                      | `true`, `false` (default) or a certificate resolver name.                                                                                          |

A route whose target cannot be resolved (no placement, no port, no known address) is `unresolved`
for that route only; the others sync.

## Traefik (`traefik-file`)

**What it does.** Writes one Traefik dynamic-configuration file per route into a directory, named
`<prefix><route>.yml`, starting with the header line `# managed by infra-plane`. It lists, overwrites
and deletes only files that carry both the prefix and the header; a file with the prefix but no
header is yours and is left alone. A write goes to a temporary file in the same directory and is
renamed over the target, so Traefik never reads half a file.

**Traefik must already watch the directory.** infra-plane never changes Traefik's own configuration.
Add the directory to Traefik's file provider yourself, with `watch: true` so changes are picked up:

```yaml
# Traefik static configuration
providers:
  file:
    directory: /etc/traefik/dynamic
    watch: true
```

**Local transport.** `dir` is a directory mounted into the infra-plane container, shared with
Traefik (a bind mount read-write for infra-plane).

```json
{
  "declarations": "/srv/iac/network.yaml",
  "proxies": [
    {
      "id": "edge",
      "adapter": "traefik-file",
      "service": "proxy",
      "dir": "/srv/traefik/dynamic",
      "transport": "local",
      "prefix": "ip-"
    }
  ]
}
```

**SSH transport.** For a proxy on another host, set `"transport": "ssh"` and `"host"` to a
host-access entity: a host set up in **Settings → Host access** (an app record), or a target in the
host hygiene file (`IP_HYGIENE_HOSTS_FILE`), with Settings records layered over the file (see
[`host-hygiene.md`](host-hygiene.md)). The host is looked up on every read, plan and apply, so a
host added in Settings, or a changed address, port, account or key reference, applies to the next
call with no restart. The connection logs in as the host's **hygiene account** (its user and key
variable); the key is read at the moment of use and never copied, logged or shown. The connection
is SFTP (a file protocol: there is no shell and no command string), confined to `dir`, and the host
key is checked against the app's known-hosts lines for the host, else the entry's known-hosts file.
That account must be allowed to write to `dir`. An unknown `host`, or a key that is not set, fails
that proxy's reads and applies with an error that names the proxy and the host (never a key) and
does not stop start-up or any other instance. The `ssh` transport needs `IP_HYGIENE=ssh`: with
hygiene off or `fake` an `ssh` proxy refuses start-up.

```json
{
  "declarations": "/srv/iac/network.yaml",
  "proxies": [
    {
      "id": "edge",
      "adapter": "traefik-file",
      "service": "proxy",
      "dir": "/etc/traefik/dynamic",
      "transport": "ssh",
      "host": "node:example-node"
    }
  ]
}
```

**Verify.**

1. Start infra-plane with `IP_NETWORK_FILE` set (and `IP_HYGIENE=ssh` for an `ssh` transport). A
   proxy host that is missing or whose key is not set does not stop start-up: that proxy's tab shows
   `refused`, and Settings → Host access shows the host's status.
2. Open the service page named by `service`. The **Routes** tab lists each declared route as `in-sync`,
   `changed` or `missing`, and each owned file that is not declared as `extra`. An instance that fails
   shows its error word instead (`unreachable` for a directory or host that cannot be reached,
   `refused` for a permission problem).
3. Press **Plan sync**. The plan page shows a **Route diff**, one unified diff per file. Approve and
   apply it as the operator.
4. The Routes tab then shows every route `in-sync`, the directory holds `ip-<route>.yml` files, and
   Traefik's dashboard (or `GET /api/http/routers`) lists the routers named `ip-<route>`.
5. The Timeline shows `network.synced`.

## The fake adapter

`"adapter": "fake"` is for the demo and tests only: an in-memory proxy that shows one changed, one
missing, one extra and one in-sync route against the demo declarations. It is refused when
`NODE_ENV=production`. `IP_NETWORK=fake` sets it up without a file.

## Plan and apply

- **Plan.** Reads the declarations, resolves targets, reads the live files, and refuses with
  `routes.up_to_date` when nothing differs. The plan holds the revision, the diff, the services
  behind the changed routes (the blast radius), and a fingerprint of the live files.
- **Apply.** Re-reads the live files and refuses when they changed since the plan (the plan is then
  invalid and must be made again). It writes exactly the previewed changes, then reads the files
  back. A partial failure is reported per file; the plan ends `failed` with the list.
- Every apply is a stored `network-sync` record and a Timeline event. No credential appears in a
  plan, a record, a log, an API answer or the UI.
