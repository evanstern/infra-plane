# Deviations from the spec (TASK-208)

1. **`--name` and `--pull` on open (D3).** The run argv also carries `--name <id>` (the sandbox id,
   `ip-` plus twelve hex digits, which is what every later call and `ps --format {{.Names}}` use)
   and `--pull <never|missing>` (the `IP_SANDBOX_CONTAINER_PULL` key). The flags listed in D3 are
   otherwise exact and asserted in full in `packages/sandbox-container/test/adapter.test.ts`.
2. **Leftovers by name, not a label template (D5).** `ps -a --filter label=infra-plane.sandbox=1
   --format {{.Names}}` is used for both CLIs because `{{.Names}}` is the one template both accept;
   a name is only returned as a leftover when it has the `ip-<12 hex>` shape.
3. **Podman registration check (D6).** Podman cannot list registered runtimes through `info`; it only
   reports its default. Start-up therefore accepts the default as registered and otherwise relies on
   the verify probe (a runtime Podman does not know fails to start the probe). With
   `IP_SANDBOX_CONTAINER_VERIFY=off` and a Podman runtime that is not its default, start-up refuses,
   because registration cannot be confirmed. Docker lists `.Runtimes` and is checked directly.
4. **Path errors (D4).** A path outside `/work` is `Forbidden`; `..`, a relative path or `/work`
   itself as a file is `Invalid`. The shared contract suite expects `NotFound` or `Forbidden` for an
   unknown sandbox with a path outside the working directory, so confinement is reported as
   `Forbidden`.
5. **Image refusal in two places (D2).** The sandbox service refuses an image missing from a
   non-empty `capabilities().images` with the new shared error code `sandbox.image_not_allowed`
   (422); the adapter also refuses it as `Invalid`. The service check covers every adapter that lists
   images.
6. **Settings row carries a line, not a new field per fact (D6).** `SandboxPort` gains optional
   `startupCheck()` and `detail()`; the status response gains an optional `detail` string, shown as a
   "Runtime" line (CLI, runtime, last verify, and "no gVisor (unsandboxed allowed)"). The "no gVisor"
   mark is shown there; the per-sandbox open record has no separate mark.
7. **Start-up check placement.** `startupCheck()` runs from `apps/server/src/index.ts` just before
   the reaper starts (through `sandboxHolder.startup`), because the port is built inside `createApp`.
8. **A timed-out exec leaves the sandbox closing.** After `<cli> kill`, the sandbox refuses further
   exec and file calls with `Conflict` until it is closed (by the service or the reaper).
9. **Host runner doc page.** The SSH runner takes an optional `doc` so its refusals name
   `docs/sandbox/container.md` for this adapter; the default is unchanged.
