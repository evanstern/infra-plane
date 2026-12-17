# Deviations: spec 171

Where the code made a decision impossible as written, the closest faithful option was taken.

1. **`GatewayAdminPort` also has `get` and `check`.** D2 names list, set, enable, disable and
   reset. `operations/gateway.ts` previews a write with `get`, and the Settings API
   (`/api/mcp-upstreams/:name/check`, and the conflict body) uses `get` and `check`, so the port
   carries those two as well. A `withGateErrors` wrapper in the core (`app/gateway-admin.ts`) maps
   the gateway's `GatewayError` to `GateError` with the same code at one place, so the operations,
   the HTTP API and the audit see what they saw before the move.
2. **`services.gateway` split in two.** `OperationServices.gateway` is now the `ToolGatewayPort`
   (catalog and call). The registry is `OperationServices.gatewayAdmin`. `portFeatures` keys the
   `gateway` port feature on `gatewayAdmin` (the operations it enables are the admin ones), and
   `AppDeps.gateway` (the in-process service handed in by tests) is renamed `gatewayService`.
   `gateway-operations.test.ts` changed from `portFeatures({ gateway })` to
   `portFeatures({ gatewayAdmin })` for that reason; no assertion changed.
3. **`validateAgainstSchema` and `offeredOf` stay in the core** (`app/ext-arguments.ts`). They are
   the argument check at plan and call time and a filter over the catalog; the relay needs
   neither. D1 moves "ext.ts (the catalog half)": the offer states, the input-schema check and the
   result rendering moved.
4. **`GatewayHttpHandler` in `apps/mcp`.** `apps/mcp` may import only the core and the contracts, so
   the route handler takes a small structural type for `handle(request)`, which the gateway
   service satisfies. `createGatewayHandler` now takes the gateway instead of `services`.
5. **Unavailable gateway on `callExt` is an outcome, on `extCatalog` an error.** The HTTP adapter's
   `callExt` returns `{ ok: false, code: "gateway.unavailable" }` (so the apply fails with the code
   and nothing is retried as a write); `extCatalog` throws `ToolGatewayError`. The gate also treats a
   thrown `ToolGatewayError` as a failed step rather than an `unknown` one. A timeout after the
   request was sent could mean the call ran; the step message carries the code and the audit
   entry, if the gateway wrote one, is the record.
6. **The degraded-turn notice is a failed tool step.** The chat has no free-text notice part, so
   the turn emits one `data-tool` step (operation `ext.unavailable`, state `failed`, summary
   "Tools from MCP servers are unavailable right now.") and stores it with the answer's tool calls.
   No new UI: the existing tool-step row shows it.
7. **Role `gateway` fills inert values for settings only the app reads.** `IP_PUBLIC_URL`,
   `IP_SESSION_SECRET`, the OIDC variables and `IP_HYPERVISOR` are required by the configuration
   schema; when `IP_ROLE=gateway` and they are unset they are filled with placeholders so a gateway
   container needs the database, the token and the upstream settings only. The role starts none of
   the things that read them.
8. **Gateway package tests that need the app live in `apps/server/test`.** The gateway package may
   not import the core, so the relay, upstream registry, caller-auth and operations tests, which
   build the core's audit service, agent keys and gate, moved to `apps/server/test` and import the
   gateway package beside the core (store: `@infra-plane/store-memory` in place of the core's
   private mini store). `@infra-plane/core/test/support` is a new test-only export of the core's
   harness for that. The gateway package keeps its own tests (util parity, ports) and the two port
   contract suites (`@infra-plane/gateway/test/contract`). The audit-hash pin test
   (`gateway-pin.test.ts`) pins the exact `AuditInput` and a `computeHash` over it, because the
   audit row's own `id` is random.
9. **The gateway's role-`gateway` readiness is `{ ready, checks: { store } }`.** It has no model
   gateway or Akashic probe.
