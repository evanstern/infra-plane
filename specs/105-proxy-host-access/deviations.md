# Deviations: spec 105 (TASK-132)

- **D1.** T002's server test was written after the implementation (it passed on its first run);
  T001's tests were run red first.
- **D2.** `apps/server/test/network-host-access.test.ts` imports the local SFTP server helper from
  `packages/host-ssh/test/support/sftp-server.ts` by relative path, because `apps/server` has no
  `ssh2` dependency and the lockfile is not changed. Typecheck and the boundaries check pass.
- **D3.** R4: the transport's error names the proxy and the host, but the network service reports a
  failed read as "cannot be read (refused)", so the name is not shown on the routes tab. The tests
  check that the call fails for that proxy only and that no key text leaks.
