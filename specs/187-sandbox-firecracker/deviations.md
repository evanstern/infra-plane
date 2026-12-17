# Deviations from the spec (TASK-209)

1. **Not proven on real Firecracker.** There is no KVM in CI or in this build environment, so
   three behaviours rest on the Firecracker and jailer documentation, not on a run: (a) the host
   sends `CONNECT 5000` and the request in one `socat` call without waiting for Firecracker's
   `OK <port>` line, relying on the bytes waiting in the socket; (b) the jailer accepts a chroot
   directory that the adapter already made and filled (the adapter must place the kernel, disks and
   config in the jail before the jailer starts, and cannot do so afterwards); (c) the jailer's pid
   file is `<exec-file name>.pid` in the jail root. The operator's first dry open (docs page,
   "Verifying") is the check; a surprise shows as a start-up or open failure naming the page.
2. **Guest agent hooks.** `ip-agent.sh` reads two test-only variables, `IP_AGENT_ROOT` (a prefix on
   every path it touches) and `IP_AGENT_TMP` (scratch directory, default `/tmp`), so the shell test
   and the fake host can run the real agent on a temporary directory. A real guest sets neither.
3. **Env lines.** The spec's `ENV <n>` lines are `NAME=<value-b64>`: the name is plain
   `[A-Za-z_][A-Za-z0-9_]*` and only the value is base64. `EXEC` writes `-` for no working
   directory. An `ERR` reply is `ERR <msg-b64>`; a missing file is the message `not found`.
4. **Timeout detection is the agent's `timeout` exit 124.** A command that itself exits 124 is
   reported as timed out. The guest image therefore needs a `timeout` program (busybox has one); the
   rootfs doc lists it. A runner-level timeout (the agent hung) kills the VM and leaves the sandbox
   closing: later calls get `Conflict` until `close`, as in the container adapter.
5. **Host programs.** The adapter also needs `socat`, `cp`, `truncate`, `mkfs.ext4`, `chown` (jailer
   only), `cat`, `kill`, `rm`, `mkdir`, `find` and `test` on the host, and start-up checks `socat`
   (`-V`) as well as KVM, the binaries, kernel and rootfs. Detaching without the jailer uses a
   constant `sh -c` script (`nohup "$@" ... & echo $!`); no caller value is ever part of a script.
6. **Jailer privilege.** The jailer needs root, and the runner cannot prefix `sudo` (argv only), so
   with the jailer on the host account must be able to run it directly (root). Documented.
7. **Config validation in zod.** `IP_SANDBOX_FC_*` are validated with a zod schema; the jailer's
   `UID`/`GID` are required with the jailer on and refused with it off, outside the schema so that
   all problems are listed together.
8. **No Settings fields beyond the detail line.** The version and jailer state ride the existing
   `detail` line ("firecracker 1.7.0, jailer on"), as in spec 186 deviation 6.
9. **`build-rootfs.sh` is checked for syntax only** (`sh -n` in the test); running it needs root,
   `mkfs.ext4` and an image export.
