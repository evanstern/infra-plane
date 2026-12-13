# Feature Specification: Out-of-process adapter plugins

**Feature branch:** `claude/project-thread-k8jklu` · **Card:** TASK-75 · **Spec:** 126 · **ADR:** 0117
**Status:** Draft. Written on the recommended answers to three decision cards posted 2026-12-13
(protocol, which ports first, how a plugin is reached); updated when the operator answers.

## Context

Third parties should ship adapters without forking infra-plane (TASK-75, feature map J1). Today
every adapter is a workspace package compiled into the one image (ADR-0005, ADR-0012). A port
already speaks neutral nouns with a fixed error vocabulary (`PortError` codes), and infra-plane
already speaks MCP as a client (source-mcp, spec 071; mcp-upstream-http, TASK-102). TASK-74
(spec 125, ADR-0115) made the realm manifest the configuration; plugins are configured there.
Evan's rules: never assume a runtime or vendor; more adapters and configuration, fewer assumptions;
docs good enough for AI-guided setup; secrets only by reference. Running a real third-party plugin
needs the operator's go-ahead (wave-5 runbook W5-OC-2); everything here is built and tested against
an example plugin in this repository.

## Design decisions

- **D1. Protocol: MCP with a contract per port.** A plugin is an MCP server (Streamable HTTP). For
  each port it implements, it exposes one tool per port method, named `<port>.<method>` (for
  example `checks.list`, `logs.query`, `metrics.series`, `expiry.list`), with an `inputSchema` and
  an `outputSchema`; results travel as `structuredContent`. A `plugin.describe` tool returns
  `{ protocol: 1, name, version, ports: [{ port, capabilities }] }`. The schemas are zod in
  packages/contracts (`plugin-protocol.ts`), and the published JSON Schemas under
  `docs/plugin-protocol/` are generated from them with a drift test. Dates are ISO strings on the
  wire. A plugin signals a port error with an MCP error result whose structured content is
  `{ code, message }`, code one of the port's `PortError` codes.
- **D2. Read ports first.** Plugins can fill four read-only ports in this task: check source
  (health), log query, metrics source and expiry source. Each port's existing configuration gains
  `kind: "plugin"` with `plugin: <name>` (and the port's usual name and placement fields). Ports
  that change things (hypervisor actions, deploy, DNS, proxy, IaC, host actions) stay in-tree; a
  later card opens them as plan steps.
- **D3. Reached by address; the operator runs it.** infra-plane never starts or hosts plugin code.
  A realm section `plugins` (file variable `IP_PLUGINS_FILE`) lists
  `{ name, url, tokenEnv?, deadlineMs? }`; `tokenEnv` names the variable that holds a bearer token
  (secrets stay out of the manifest, ADR-0115). How the plugin runs (container, Podman, systemd,
  another host) is the operator's choice.
- **D4. Adapter package `packages/adapter-plugin-mcp`.** One package implements the four ports
  over MCP. It reuses the MCP client pattern of source-mcp (lazy connection, static bearer token
  never logged, deadline per call). It validates every reply against the contract with zod, caps a
  reply's size (1 MiB) and count (the port's own limits, for example `MAX_CHECK_RESULTS`), maps
  transport failures to `Unreachable`, 401/403 to `Forbidden`, a schema mismatch to `Invalid`
  naming the tool and field (never the payload), and a missing tool to `Unsupported`. Plugin text
  goes through the same redaction as other adapters.
- **D5. Start-up check.** With plugins configured, start-up validates the manifest section and the
  references (`plugin:` names a configured plugin; one plugin per name). It does not contact
  plugins at start-up; the first use calls `plugin.describe` and checks that the protocol version
  is 1 and the port is offered, else `Unsupported` naming the plugin and port. `realm check` reports
  the same configuration problems.
- **D6. Plugin kit and example plugin.** `packages/plugin-kit` (TypeScript) builds a plugin server
  from handler functions typed by the contracts, so an author writes the port logic only.
  `examples/plugin-example` uses it to serve all four ports with fixed data; it is the test and
  demo plugin (a loopback port in the demo, like other fixtures). Authors in other languages use
  the JSON Schemas and any MCP SDK.
- **D7. Contract suites.** Each of the four ports' existing contract suites runs against
  adapter-plugin-mcp talking to the example plugin, so a plugin that passes them behaves like an
  in-tree adapter. A `plugin conformance` command (`node apps/server/dist/realm.js plugin-check
  <name>`) runs the read-only conformance calls against a configured plugin and prints pass/fail
  per tool; it reads only.
- **D8. Settings.** Settings > Adapters (or the existing Settings list of configured sources, per
  product SPEC §12, §14.6) marks plugin-backed adapters "out of process" with the plugin's name,
  version and URL host, and a Check button that calls `plugin.describe`. Read-only.
- **D9. Docs.** `docs/plugins.md`: what a plugin is, the trust model (it sees only the calls
  infra-plane makes and holds no infra-plane key; its answers are validated; it can't write), the
  tool list per port, the realm section with a copy-paste example, how to run the example plugin,
  how to verify (`plugin-check`, Settings Check). `docs/deploy.md` gains `IP_PLUGINS_FILE`.
- **D10. ADR-0117** records D1-D3 and the trust model.

## Acceptance criteria

1. A plugin written against the published schemas fills a health, log, metrics or expiry source
   with no change to infra-plane code, configured only in the realm manifest plus a token variable.
2. The four ports' contract suites pass against the example plugin through adapter-plugin-mcp.
3. A plugin that times out, refuses, answers off-schema or lacks a tool yields the port's
   `PortError` code with a message naming the plugin and tool, never the payload or token.
4. Settings shows plugin-backed adapters as out of process, and Check reports the plugin's describe.
5. Docs take an author from zero to a passing `plugin-check`.

## Tests

- Contracts: schema round-trips; JSON Schema drift test.
- adapter-plugin-mcp: each port's contract suite against the example plugin; error mapping
  (timeout, 401, 403, off-schema, missing tool, oversized reply, wrong protocol version).
- Config: `plugins` section and `kind: plugin` references validated with messages naming the docs.
- plugin-kit: a handler's output is validated before it leaves.
- Web: Settings marks out-of-process adapters; e2e in the demo with the example plugin.
