# Deviations: spec 172

Where the code made a decision impossible as written, or left it open, the closest faithful option
was taken. `IP_AUTHZ=legacy` is unchanged throughout: no decision, no `authz` mark on any row.

1. **The zod to Cedar mapper and the tool action specs live in the core** (`app/authz/tool-schema.ts`,
   `toolActionSpecs` in `enforce.ts`), not in `packages/authz-cedar`. The core already owns zod and
   the registry; `authz-cedar` takes the specs and writes the schema text (`src/schema.ts`), so it
   gains no zod dependency. The generator script is `packages/authz-cedar/scripts/generate-schema.mjs`
   (`pnpm --filter @infra-plane/authz-cedar run generate`).
2. **`AuthzRequest` has an optional `group`.** A tool action is not enough for the legacy and fake
   adapters (they decide on the coarse action), and Cedar needs the action's parent to evaluate
   `action in Action::"read"` without a schema at decision time. The service passes the coarse group
   beside the tool action; the Cedar adapter builds the action entity with that parent. The
   `authz.denied` refusal text and audit row keep naming the coarse action, as today.
3. **`taint` is part of `CallContext`** in the static schema (so coarse requests carry it too), and a
   tool action repeats the context fields with `input?` added, because Cedar has no record extension.
4. **List filtering uses a probe grant, not the caller's bindings.** `tools/list` has no resource, and
   deciding on the estate with a scoped caller's real bindings would hide tools they may call under
   their scope. `toolAllowed` decides on the estate with `context.input` absent and the caller's role
   replaced by an owner grant (a person) or an operator grant (an agent key, as `tierAllows` does), so
   only a forbid or a tier hides a tool. A role or scope gap still shows at call time, as today.
5. **The gateway decides HTTP callers only.** `tools/call` and `tools/list` on `/mcp/gateway/:upstream`
   go through `GatewayPolicyPort`. The in-process `callExt` (chat and `/mcp` pass-through operations)
   was already decided by `authorizeOperation` as `ext.read`/`ext.change`, so it is not decided twice.
   A tool the upstream's offers do not name counts as `ext.change`. With the gateway role
   (`IP_ROLE=gateway`) there is no authorization service in the process, so no port is wired and
   behaviour is as before; wiring one there is for the stage that splits the stores.
   Under `cedar`, an agent key's tier now also applies to raw gateway calls (a read-only key can no
   longer call an `ext.change` tool through the HTTP route); under `legacy` nothing changes.
6. **Existing deployment-style policies were rewritten from `==` to `in`** where tests used them
   (`authz-cedar/test/policies.test.ts`, `apps/server/test/authz-config.test.ts`): that is the
   change D2 makes. No assertion was loosened.
7. **No "log-only" badge in Settings.** People and access lists only the policy file names, not the
   policies, so there was nothing to badge (D8 is conditional on a policy list).
8. **`authz` is a new optional field on audit rows** (contract `auditAuthzSchema`, core `AuditInput`,
   hashed only when present). The would-deny row has outcome `allowed` (the call goes ahead), and its
   `authz` is `{ decision: "allow", policyIds: <log-only ids> }`; its span gets `authz.would_deny=true`.
9. **The policy help page is new** (`docs/help/write-a-policy.md`): no help note documented Cedar
   policies (`docs/authorization.md` does, outside the help wiki). `==` on a coarse action is refused
   with that path in the message.
10. **`z.literal` is omitted** from `context.input` (D3 lists only string, enum, integer, boolean,
    array and object); so is any `z.union` whose members do not map to one Cedar type.
