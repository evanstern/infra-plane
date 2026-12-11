# Workload runtime: the relay and the hosts file

infra-plane reads what runs on a host (stacks, containers, volumes, networks, logs) and can
restart or stop a container through a plan. It never talks to a container engine's socket
directly. Each host runs a read-limited relay, and infra-plane reaches the relay over HTTP(S).
This page says what the relay must allow, shows one way to run it, and describes the hosts file.
The decision is ADR-0026; the design is `specs/044-workload-runtime/`.

## A real host needs the operator's go-ahead

Do not point infra-plane at a real host, and do not start a relay on one, until the operator has
said so for that host. Development and tests use the fake runtime (`IP_RUNTIME=fake`) and a local
fixture server only. Everything below uses placeholders; replace them in deployment configuration,
never in this repository.

## What the relay allows

The adapter calls these endpoints and no others. The relay must allow exactly these:

| Method | Path                       | Used for                                 |
| ------ | -------------------------- | ---------------------------------------- |
| GET    | `/_ping`                   | Is the host answering                    |
| GET    | `/version`                 | Engine version                           |
| GET    | `/containers/json`         | List workloads                           |
| GET    | `/containers/{id}/json`    | Start time, health, restart count, image |
| GET    | `/containers/{id}/logs`    | Read and follow logs                     |
| GET    | `/volumes`                 | List volumes                             |
| GET    | `/networks`                | List networks                            |
| POST   | `/containers/{id}/restart` | Restart a workload (only through a plan) |
| POST   | `/containers/{id}/stop`    | Stop a workload (only through a plan)    |

Nothing else: no create, start, exec, delete, image, build, swarm or system endpoint. The adapter
refuses any other call before it opens a socket, so the relay is the second fence, not the only one.

### What the relay flag cannot narrow

Verified against the upstream socket-proxy README: its `ALLOW_RESTARTS` flag permits
`POST /containers/{id}/stop`, `/restart` and `/kill`, so the relay flag cannot narrow the write
surface to restart and stop alone. infra-plane never calls kill: the adapter has no kill method,
and its tests prove that only the allow-listed endpoints in the table above are called. The flag
is still wider than that list. An operator who needs a strict allow-list must put a path-level
rule (a reverse proxy that permits only the paths above) in front of the relay.

That image also grants `EVENTS`, `PING` and `VERSION` by default. infra-plane does not use
events, so set `EVENTS: "0"` explicitly; `PING` and `VERSION` are used and stay on.

If the relay answers 403 for `/volumes` or `/networks`, infra-plane shows that section as not
offered by the host. A 403 on restart, stop, logs or an inspect is shown as forbidden for that
action. Neither is reported as the host being unreachable.

## Example: an off-the-shelf Docker socket proxy

Run one proxy per host, next to the engine, on a private address. This example uses a
general-purpose socket proxy image. Pin its tag, mirror it in your own registry, and check the
variable names against the version you pin; they are the proxy's, not infra-plane's.

```yaml
# compose.relay.yaml on the container host (placeholders only)
services:
  docker-relay:
    image: registry.example.internal/mirror/docker-socket-proxy:<pinned-tag>
    restart: unless-stopped
    environment:
      # Read endpoints
      CONTAINERS: "1" # /containers/json, /containers/{id}/json, /containers/{id}/logs
      VOLUMES: "1" # /volumes
      NETWORKS: "1" # /networks
      PING: "1" # /_ping
      VERSION: "1" # /version
      EVENTS: "0" # on by default in the image; infra-plane does not use it
      # Everything that writes stays off, except the two actions below.
      POST: "0"
      ALLOW_RESTARTS: "1" # POST /containers/{id}/restart, and also /stop and /kill (see above)
      ALLOW_STOP: "1" # POST /containers/{id}/stop
      ALLOW_START: "0"
      EXEC: "0"
      IMAGES: "0"
      INFO: "0"
      SYSTEM: "0"
      AUTH: "0"
      SECRETS: "0"
      SWARM: "0"
      TASKS: "0"
      SERVICES: "0"
      NODES: "0"
      BUILD: "0"
      COMMIT: "0"
      CONFIGS: "0"
      DISTRIBUTION: "0"
      PLUGINS: "0"
      SESSION: "0"
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock:ro
    ports:
      # Bind to the host's private address only, never 0.0.0.0.
      - "<relay-bind-address>:2375:2375"
```

The proxy answers plain HTTP and does not check a bearer token itself. Keep it on a private
network that only infra-plane can reach. When you need a token or TLS, put a small reverse proxy
in front of it that checks the `Authorization: Bearer` header and terminates TLS, then name the
token variable and the certificate files in the hosts file below. A proxy that does mutual TLS
works the same way: give infra-plane the CA, the client certificate and the client key.

Check the relay before you configure infra-plane. From a machine that may reach it, a `GET` of
`/containers/json` must answer, and a `GET` of `/images/json` or a `POST` of
`/containers/create` must answer 403.

## The hosts file

Set `IP_RUNTIME_HOSTS_FILE` to the path of a JSON file in deployment configuration. It is an
array, one object per host:

```json
[
  {
    "name": "docker-example-01",
    "kind": "docker",
    "url": "https://docker-example-01.example.internal:2376",
    "vmid": 9001,
    "tokenEnv": "IP_RELAY_TOKEN_DOCKER_EXAMPLE_01",
    "caFile": "/run/infra-plane/pki/relay-ca.pem",
    "certFile": "/run/infra-plane/pki/client.pem",
    "keyFile": "/run/infra-plane/pki/client-key.pem"
  },
  {
    "name": "docker-example-02",
    "kind": "docker",
    "url": "http://docker-example-02.example.internal:2375"
  }
]
```

| Field                 | Required      | Meaning                                                                                                          |
| --------------------- | ------------- | ---------------------------------------------------------------------------------------------------------------- |
| `name`                | yes           | The host's name in infra-plane. Unique. Letters, digits, `_`, `.`, `-`; starts with a letter or digit.           |
| `kind`                | yes           | `docker` or `fake`. Any other value refuses start-up.                                                            |
| `url`                 | with `docker` | The relay's origin, `http://` or `https://`. Not allowed for `fake`.                                             |
| `vmid`                | no            | The VM the host runs on. Places the host's stacks under that VM; omit it for an unplaced host.                   |
| `tokenEnv`            | no            | The name of the environment variable that holds this host's bearer token. The token itself is never in the file. |
| `caFile`              | no            | PEM file that signed the relay's certificate.                                                                    |
| `certFile`, `keyFile` | together      | Client certificate and key for mutual TLS.                                                                       |

Rules:

- A misspelled or unknown key refuses start-up. There is no per-host switch that turns a
  capability off; a capability the relay does not offer shows up as a 403 and is treated as absent.
- Two hosts with the same `name` refuse start-up.
- A `tokenEnv` that names an unset variable refuses start-up. The message names the variable, never a value.
- Unset `IP_RUNTIME_HOSTS_FILE` (and `IP_RUNTIME`): the feature is absent. No route, tool or tree
  level answers, and the plan actions are refused as an unknown host.
- `IP_RUNTIME=fake` is the demo: two fake hosts placed on the fake hypervisor's VMs. It cannot be
  combined with the file, and it is refused when `NODE_ENV=production`.
- `IP_RUNTIME_POLL_SECONDS` sets the poll interval (default 30).

Mount the file and the secrets read-only into the infra-plane container and pass the token
variables through the secrets mechanism of your deployment. The file names variables and paths,
so it holds nothing secret and still stays out of the repository.
