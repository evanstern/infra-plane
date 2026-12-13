---

number: 0117
title: Adapter plugins are out-of-process MCP servers reached by address, for four read ports
date: 2026-12-13
status: Proposed
tags: [architecture, plugins, adapters, mcp, security]
---

# ADR-0117: Adapter plugins are out-of-process MCP servers reached by address, for four read ports

## Context

Every adapter today is a workspace package compiled into the one image (ADR-0005, ADR-0012). A
third party that wants infra-plane to read a monitor, a log store or an expiry source it has no
adapter for has to fork it (TASK-75, feature map J1). The ports already speak neutral nouns with a
fixed error vocabulary (`PortError` codes), and infra-plane already speaks MCP as a client
(`source-mcp`, spec 071; `mcp-upstream-http`, TASK-102). The realm manifest (ADR-0115) is the
configuration, so plugins are configured there. The project rules are to assume no runtime and no
vendor, to keep secrets out of configuration (ADR-0002), and to document well enough for an AI
assistant to follow.

This ADR is **Proposed**. It records the design as built on the recommended answer to each of three
decision cards posted on 2026-12-13 (protocol, which ports first, how a plugin is reached). It
becomes Accepted when the operator answers those cards; a different answer is a new ADR that
supersedes this one. Running a real third-party plugin needs the operator's go-ahead (wave-5
runbook W5-OC-2); everything built here is tested against an example plugin in this repository.

## Decision

1. **The protocol is MCP, with a contract per port (D1).** A plugin is an MCP server over
   Streamable HTTP. For each port it offers it exposes one tool per port method, named
   `<port>.<method>` (`checks.list`, `logs.query`, `logs.count`, `logs.native`, `metrics.hosts`,
   `metrics.containers`, `expiry.read`), each with an `inputSchema` and an `outputSchema`, and
   results travel as `structuredContent`. `plugin.describe` returns
   `{ protocol: 1, name, version, ports: [{ port, capabilities }] }`. The schemas are zod in
   `packages/contracts` (ADR-0021); JSON Schemas generated from them are published under
   `docs/plugin-protocol/`, with a test that fails on drift, so an author in any language uses
   any MCP SDK. A plugin signals a port error with an MCP error result carrying
   `{ code, message }`, code one of the port's `PortError` codes.
2. **Four read ports first (D2).** Plugins can fill the check source, log query, metrics source and
   expiry source ports. Each port's configuration gains `kind: "plugin"` with `plugin: <name>` (the
   expiry file's discriminator is `adapter`, so it gains `adapter: "plugin"`; a health source adds
   `port: "checks" | "metrics"`). Ports that change things (hypervisor actions, deploy, DNS, proxy,
   IaC, host actions) stay in the image; a later card opens them as plan steps behind the gate.
3. **A plugin is reached by address, and the operator runs it (D3).** infra-plane never starts or
   hosts plugin code. A realm section `plugins` (`IP_PLUGINS_FILE`) lists
   `{ name, url, tokenEnv?, deadlineMs? }`. `tokenEnv` names the variable that holds a bearer token;
   the token is never in the manifest. How the plugin runs (container, Podman, systemd, another
   host) is the operator's choice.
4. **One adapter package, validated at the boundary (D4, D5).** `packages/adapter-plugin-mcp`
   implements the four ports over MCP, with one client per plugin shared by every port that names
   it: a lazy connection, a static bearer token that is never logged, a deadline per call. Every
   reply is validated against the contract with zod and capped (1 MiB, and each port's own count
   limits); transport failure is `Unreachable`, 401 and 403 are `Forbidden`, an off-schema reply is
   `Invalid` naming the plugin, tool and field (never the payload), and a missing tool or port is
   `Unsupported`. Plugin text goes through the same redaction as other adapters. Start-up validates
   the manifest section and the references and does not contact a plugin; the first use calls
   `plugin.describe`.
5. **A kit, an example and a conformance command (D6, D7).** `packages/plugin-kit` builds a plugin
   server from handlers typed by the contracts and validates each output before it leaves.
   `examples/plugin-example` serves all four ports with fixed data and is the test and demo plugin.
   The four ports' existing contract suites run against the adapters talking to it, and
   `realm plugin-check <name>` runs read-only conformance calls against a configured plugin.
   Settings lists plugin-backed adapters as out of process, with a Check that runs
   `plugin.describe` (D8).

### The trust model

A plugin is code the operator chose to run and to point infra-plane at; infra-plane's job is to
bound what that choice can cost.

- A plugin **sees only the calls infra-plane makes**: neutral questions with their parameters. It
  learns nothing else about the estate, the operator or the other sources.
- A plugin **holds no infra-plane key**. The only credential it can receive is the one bearer
  token the operator set for it; it never receives an agent key, a session or any other secret.
- Its **answers are validated** against the published contract, size-capped and redacted before
  anything uses them, and a failure names the tool and field, never the payload. Text from a plugin
  is data, never an instruction.
- It **cannot write**. The four ports are read-only, no plugin tool changes anything, and nothing
  writes to a plugin.
- It **cannot be started, stopped or updated** by infra-plane, and it does not run in the image's
  process: a crash or a hang costs a deadline and an `Unreachable`, not the process.

What this model does not claim: a plugin can still answer wrongly within the schema (a false
"healthy"), and it sees the bearer token and the questions asked of it. The operator trusts a
plugin as much as the source it reads.

## Alternatives considered

- **gRPC (or another bespoke RPC).** Stronger typed codegen and streaming, but infra-plane would
  gain a second client stack and authors would need a toolchain the project would have to document
  and support, where MCP is already a client in the codebase, has SDKs in most languages, and is
  what the assistant side of the product speaks. Rejected for cost without a need streaming does
  not yet create.
- **Plain JSON over HTTP.** The smallest to implement, but it invents a discovery handshake, tool
  naming, error shape and auth convention that MCP already defines, and gives authors no SDK. The
  schemas would still need publishing. MCP with the schemas published gives the same wire with the
  conventions free.
- **infra-plane starts the plugin process (a subprocess or a sidecar it manages).** It would make
  adoption one step easier, but it makes infra-plane responsible for running third-party code with
  the process's privileges and for an assumption about the runtime (containers, a package manager,
  a language). Reaching a plugin by address assumes nothing about how it runs and keeps the trust
  boundary at the network edge.

## Consequences

- A plugin written against the published schemas fills a health, log, metrics or expiry source
  with no change to infra-plane code, configured only in the manifest plus a token variable.
- The image gains a dependency on the MCP client in one more package, and the demo runs the example
  plugin in-process on a loopback port (`IP_PLUGIN_EXAMPLE_PORT`, refused when
  `NODE_ENV=production`), so the demo image ships `examples/plugin-example`.
- The plugin protocol is a public contract: a change to a tool's schema is a protocol version
  change (`protocol` in `plugin.describe`), not an edit.
- Opening a write port to plugins needs its own ADR: the gate, approval and credential model
  (ADR-0009, ADR-0101) must hold for an adapter that runs outside the process.
- Until the operator answers the decision cards this ADR stays Proposed; the code is reversible by
  removing `kind: plugin` and the `plugins` section.

## References

- Spec: `specs/126-adapter-plugins/`
- Operator docs: `docs/plugins.md`; protocol schemas: `docs/plugin-protocol/`
- ADR-0002, ADR-0005, ADR-0009, ADR-0012, ADR-0021, ADR-0101, ADR-0115
