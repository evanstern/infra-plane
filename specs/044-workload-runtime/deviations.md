# Deviations: Workload runtime (spec 044)

## Phase 1

- **D1. Interim gate exhaustiveness.** Adding `workload.restart` and `workload.stop` to
  `PLAN_ACTIONS` broke the exhaustive switches in `packages/core/src/app/gate.ts`. The gate now
  refuses both with `GateError("unsupported", "... is not yet supported by the gate")` (test:
  `packages/core/test/gate-workload-interim.test.ts`). **Phase 3 (T010 to T012) replaces this** with
  the workload action family and deletes the interim test.
- **D2. Interim wire narrowing.** The plan `target` on the wire is now a union (VM target with an
  optional `kind`, or the workload target), so `packages/ui/src/components/ds/plan-card.tsx` and
  `apps/web/app/routes/plans.tsx` narrow on it (workload shows its name and host). Phase 5 gives
  workload plans their own presentation.
- **D3. Plan `fingerprint` and top-level `vmid` stay VM-shaped on the wire.** The union
  `workloadFingerprintSchema` and the nullable `vmid` are exported/needed only when the gate can
  create workload plans; widening them now would break every fingerprint consumer in the UI.
  T012 widens `planSchema.fingerprint` and `planSchema.vmid` (nullable) with the family.
- **D4. `planChangeRequestSchema` is unchanged** (still `vmid`-keyed). The `{ host, workloadId }`
  request shape belongs to the API/MCP phase (T015, T016).
- **D5. Contract suite location.** tasks.md T005 names `packages/core/test/runtime-port-contract.ts`;
  the backup-source suite it should mirror lives in `packages/core/test/contract/` and is exported
  through `@infra-plane/core/test/contract`. The runtime suite is
  `packages/core/test/contract/runtime.contract.ts`, exported as `runtimeContract`.
- **D6. Registry codes are dotted** (`runtime.host_not_found`, ...) as in contracts/surfaces.md,
  unlike the existing kebab-case codes. The registry has one flat group, so they are appended
  after `internal`.
