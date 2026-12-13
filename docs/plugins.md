# Adapter plugins

An adapter plugin is a small server you run next to infra-plane that fills one or more read-only
ports (health checks, host and container metrics, logs, expiry) with your own data source, so a
monitor or a log store infra-plane has no adapter for can still be read, with no change to
infra-plane. The decision is ADR-0117; the design is `specs/126-adapter-plugins/`.

A plugin is an MCP server over Streamable HTTP. infra-plane is the MCP client: it connects to the
plugin's address, asks the plugin to describe itself, and calls one tool per port method. infra-plane
never starts, hosts or stops a plugin. You run it however you run your other services (a container,
Podman, systemd, another machine).

## What a plugin can and cannot do

- **It sees only the calls infra-plane makes.** A plugin receives a neutral question (for example a
  log query with label selectors, terms and a time window) and answers it. It is not told who asked,
  what the rest of the estate looks like or what other sources exist.
- **It holds no infra-plane key.** infra-plane may send the plugin one bearer token that you chose
  for it (`tokenEnv`, below); the plugin never receives an infra-plane agent key, session or secret.
- **Its answers are validated.** Every reply is checked against the contract in
  `docs/plugin-protocol/` before infra-plane uses it. A reply that is off the schema, over 1 MiB, or
  over a port's own limit is refused as `Invalid` with a message that names the plugin, the tool and
  the field, never the payload. Text from a plugin goes through the same redaction as every other
  adapter's text.
- **It cannot write.** The four ports are read-only. A plugin has no tool through which infra-plane
  changes anything, and infra-plane gives it none. Ports that change things (hypervisor actions,
  deploys, DNS, proxy, IaC, host actions) stay in the image.
- **A failure is an ordinary port error.** A plugin that times out or cannot be reached is
  `Unreachable`; one that refuses the token (401 or 403) is `Forbidden`; one that lacks a tool or does
  not offer the port is `Unsupported`. The messages name the plugin and the tool.

## The tools, by port

A plugin offers any of the four ports. For each port it offers, it serves every tool of that port.
Each tool has an `inputSchema` and an `outputSchema` in `docs/plugin-protocol/` (generated from
`packages/contracts/src/plugin-protocol.ts`, with a test that keeps them in step), and the result
travels as the tool's `structuredContent`. Dates are ISO 8601 strings with an offset.

| Tool                 | Port      | What it returns                                                              | When                       |
| -------------------- | --------- | ---------------------------------------------------------------------------- | -------------------------- |
| `plugin.describe`    | (always)  | `{ protocol: 1, name, version, ports: [{ port, capabilities }] }`            | Always                     |
| `checks.list`        | `checks`  | Every check the monitor runs, each with its newest results first.            | The port is offered        |
| `logs.query`         | `logs`    | Log lines matching a neutral query, newest first.                            | The port is offered        |
| `logs.count`         | `logs`    | Counts of the lines matching a neutral query, in ascending time buckets.     | The port is offered        |
| `logs.native`        | `logs`    | Log lines for a query in the store's own language.                           | `capabilities.nativeQuery` |
| `metrics.hosts`      | `metrics` | The latest sample of every host.                                             | The port is offered        |
| `metrics.containers` | `metrics` | The latest sample of every container.                                        | `capabilities.containers`  |
| `expiry.read`        | `expiry`  | What expires, which tunnels are up, and the subjects that could not be read. | The port is offered        |

`plugin.describe` must report `protocol: 1`. The first use of a plugin calls it and checks the
protocol and that the port is offered; a plugin that fails either is `Unsupported`, naming the plugin
and the port. Nothing contacts a plugin at start-up.

A plugin signals a port error with an MCP error result whose structured content is
`{ code, message }`. `code` is one of `Unreachable`, `Forbidden`, `Invalid`, `Unsupported` (and
`NotFound` on the expiry port). The message must not carry a secret.

## Configure it: the `plugins` section and `kind: plugin`

Plugins are listed in the realm manifest's `plugins` section (`IP_PLUGINS_FILE`, a JSON file, if you
use files instead of a manifest, `docs/adopting.md`). Each entry is
`{ name, url, tokenEnv?, deadlineMs? }`:

- `name`: how ports refer to the plugin. Letters, digits, dots, dashes and underscores. Unique.
- `url`: the plugin's MCP endpoint, `http` or `https`.
- `tokenEnv`: the name of the environment variable that holds a bearer token for this plugin. The
  token is never written in the manifest (ADR-0002, ADR-0115). A variable that is unset stops
  start-up and the problem names the variable only.
- `deadlineMs`: a bound on one call, in milliseconds (default 10000).

A port then names the plugin. The four ports follow the shape each already has:

- **Health checks and metrics** (`healthSources`): a source with `kind: "plugin"`, `plugin`, and
  `port: "checks"` or `port: "metrics"`, plus the usual `placement`, `overrides` and `thresholds`.
- **Logs** (`logs`): `store` with `kind: "plugin"` and `plugin`.
- **Expiry** (`expiry`): a source with `adapter: "plugin"` and `plugin` (expiry sources are chosen by
  `adapter`, as `tls`, `rdap` and `tailscale` are).

A reference to a plugin that is not listed stops start-up with a problem that names the file, the
entry and `docs/plugins.md`. `realm check` reports the same problems.

A copy-paste manifest that reads all four ports from one plugin (replace the placeholders):

```yaml
version: 1
plugins:
  - name: inventory
    url: https://plugin.example.internal:8787/mcp
    tokenEnv: IP_PLUGIN_INVENTORY_TOKEN
    deadlineMs: 8000
healthSources:
  - name: inventory-checks
    kind: plugin
    plugin: inventory
    port: checks
  - name: inventory-metrics
    kind: plugin
    plugin: inventory
    port: metrics
logs:
  store:
    kind: plugin
    name: inventory-logs
    plugin: inventory
expiry:
  sources:
    - adapter: plugin
      name: inventory-expiry
      plugin: inventory
```

Set the token where you set your other secrets, for example `IP_PLUGIN_INVENTORY_TOKEN` as an
environment variable or a mounted secret file. `docs/realm.schema.json` gives editors completion
for the `plugins` section. One client is made per plugin and shared by every port that names it, so
a plugin that serves several ports is reached over one connection.

## Run the example plugin

`examples/plugin-example` is a plugin that serves all four ports with fixed data. It is the test
and demo plugin, and a starting point for your own.

```
pnpm --filter @infra-plane/plugin-example build
node examples/plugin-example/dist/main.js 8787
```

It listens on `127.0.0.1:8787` at `/mcp`. Environment variables: `PORT` (instead of the argument),
`HOST` (default `127.0.0.1`; set `0.0.0.0` inside a container), and `EXAMPLE_PLUGIN_TOKEN` (when set,
requests without `Authorization: Bearer <token>` are answered 401; set it whenever the plugin is
reachable beyond loopback). In the demo stack the server runs it in-process on a loopback port
(`IP_PLUGIN_EXAMPLE_PORT`, demo only) and one health source reads through it.

To point infra-plane at it, list it in `plugins` with `url: http://127.0.0.1:8787/mcp`, and add a
source with `kind: plugin` as above.

## Write your own

In TypeScript, `packages/plugin-kit` builds the server from handler functions typed by the
contracts, so you write the port logic only, and every handler's output is validated before it
leaves (a plugin that would answer off the schema answers `Invalid` instead). Read
`examples/plugin-example/src/index.ts` for a complete plugin.

In any other language, use the JSON Schemas in `docs/plugin-protocol/` (one input and one output
schema per tool, and `error.schema.json`) with any MCP SDK that serves Streamable HTTP: expose the
tools above by name, give each an input and output schema, return the result as
`structuredContent`, and answer a port error as an error result with `{ code, message }`. Stay
within the schema's limits (for example at most 10000 log lines per reply, and 1 MiB per reply).

## Verify it

1. **Conformance, from the command line.** With the configuration in place (the same variables and
   files the app reads), run:

   ```
   node apps/server/dist/realm.js plugin-check inventory
   ```

   (In the image: `docker run --rm ... node apps/server/dist/realm.js plugin-check inventory`.) It
   loads the configuration, describes the plugin, then calls each read tool the plugin offers once
   with a small fixed input and prints one line per tool:

   ```
   pass  plugin.describe  example 1.0.0, protocol 1, ports: checks, logs, metrics, expiry
   pass  checks.list      3 checks
   FAIL  logs.count       Invalid: plugin inventory logs.count reply is off schema at buckets.0.count
   1 of 8 checks failed for plugin inventory
   ```

   It exits 0 when every tool passes and 1 when any fails or the plugin cannot be described. It only
   reads, and prints counts and reasons, never what the plugin returned.
2. **Settings.** Settings > Adapter plugins lists each plugin as "out of process" with its name, the
   host it is reached at (the path and any token are left out), the sources that use it, and a Check
   button that runs `plugin.describe` and shows the version, the protocol and the ports offered.
   Check is read-only and audited as a read.

## Troubleshooting

| You see                                                 | Meaning                                                         |
| ------------------------------------------------------- | --------------------------------------------------------------- |
| `plugin "x" is not listed in IP_PLUGINS_FILE`           | A port names a plugin the `plugins` section does not list.      |
| `tokenEnv NAME is not set`                              | The variable named by `tokenEnv` is empty at start-up.          |
| `plugin x is unreachable` / `timed out`                 | Nothing answered at the URL within `deadlineMs`.                |
| `plugin x refused the token (status 401)`               | The token variable holds a token the plugin does not accept.    |
| `plugin x does not offer port logs`                     | `plugin.describe` does not list the port a source uses.         |
| `plugin x lacks tool logs.count of port logs`           | The plugin offers the port but does not serve one of its tools. |
| `plugin x speaks protocol 2, not 1`                     | The plugin is built against another protocol version.           |
| `plugin x logs.query reply is off schema at lines.0.at` | The reply broke the contract at that field.                     |
