# Plan: spec 105 (TASK-132)

## Design

- **D1. Target provider in host-ssh.** `SshManagedDirOptions.target` becomes
  `target: SshFileTargetConfig | (() => Promise<SshFileTargetConfig>)`. The resolved shape gains
  `knownHosts?: readonly string[]` beside `knownHostsPath?`, and `privateKey` may be a string or a
  `() => string` called inside the session. The provider is awaited at the start of every
  session. Existing callers that pass a static object keep working.
- **D2. network-wiring.** `NetworkWiringOptions` gains `hostAccess?: HostAccessService`.
  `sshTransport` builds a provider that calls `hostAccess.targets()`, finds `entity === entry.host`
  and maps it (address, port, `hygiene.user`, `privateKey: () => resolveIdentity(readKey(...))`,
  `knownOf(t)` from host-wiring). Not found throws a `NetworkError("refused", ...)` naming proxy and
  host; `HostKeyNotAvailableError` maps to a refused error naming the key variable only.
- **D3. Wiring order.** `app.ts` builds host ports before the network wiring already; pass
  `hostAccess: hostPorts?.hostAccess` into both `buildNetworkWiring` calls (gate-time and
  fallback). The fallback path must reuse the same host access service (no second instance).
- **D4. R6.** `buildNetworkWiring` throws at start-up when an `ssh` proxy is configured and
  `options.hostAccess` is absent or hygiene is `fake`.
- **D5. Tests.** Extend `packages/host-ssh/test/file-transport.test.ts` (provider called per session,
  known-hosts lines). Add `apps/server/test/network-host-access.test.ts`: real
  `createHostAccessService` over the memory record store with an app record only, the local SFTP
  test server from host-ssh's tests, a `route.sync` plan and apply through the network service.
  Extend `network-redaction.test.ts` for SC4.
- **D6. Docs.** `docs/proxy-routes.md` SSH transport section and the `host` row.

## Files

packages/host-ssh/src/file-transport.ts, apps/server/src/network-wiring.ts, apps/server/src/app.ts,
apps/server/test/network-*.test.ts, packages/host-ssh/test/file-transport.test.ts,
docs/proxy-routes.md.
