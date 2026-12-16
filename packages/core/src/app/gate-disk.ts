// The disk-grow action family (spec 062, ADR-0034): `vm.disk.grow` grows one disk of one VM to an
// absolute size through the hypervisor port's optional `resizeDisk`. Plan time refuses a shrink
// (`vm.disk_shrink`) and a size above the configured ceiling (`vm.disk_ceiling`) before any plan
// exists; the preview states the old and new size and that the guest filesystem is not resized.
// The VM's fingerprint, counter and task follow are the gate's own, lent through `deps`.
import { captureFingerprint, driftFields, type Fingerprint } from "../domain/fingerprint.js";
import {
  GateError,
  isCertRenewalTarget,
  isDiscoveryTarget,
  isDrillTarget,
  isExtTarget,
  isHostCommandTarget,
  isIacTarget,
  isMountTarget,
  isNetworkTarget,
  isNodeTarget,
  isStackTarget,
  isWorkloadTarget,
  newStep,
  type PlanRecord,
  type PlanStep,
} from "../domain/plan.js";
import type { IssuedCredential } from "../ports/credential-broker.js";
import type { HypervisorPort, TaskRef, Vm, VmRef } from "../ports/hypervisor.js";
import type {
  ActionFamily,
  GateKit,
  PlanInput,
  PlannedChange,
  TargetCounterRef,
} from "./gate-family.js";

export interface DiskFamilyDeps {
  readonly hypervisor: HypervisorPort;
  readonly adapter: string;
  /** Largest size a plan may ask for, in GiB; absent: no ceiling. */
  readonly ceilingGiB: number | undefined;
  /** Finds a VM by id through the gate's reads; throws GateError `not-found`. */
  readonly locate: (vmid: number) => Promise<Vm>;
  /** Wraps a hypervisor read so Unreachable becomes a gate refusal. */
  readonly hv: <T>(fn: () => Promise<T>) => Promise<T>;
  readonly counter: (vmid: number) => TargetCounterRef;
  /** Starts a task, follows it to a final status and records the step (the gate's own runner). */
  readonly follow: (
    plan: PlanRecord,
    step: PlanStep,
    start: (ref: VmRef, credential?: IssuedCredential) => Promise<TaskRef>,
  ) => Promise<PlanStep["status"]>;
}

export const DISK_GROW_ACTION = "vm.disk.grow";

export const createDiskFamily = (kit: GateKit, deps: DiskFamilyDeps): ActionFamily => {
  const { hypervisor, adapter } = deps;

  const vmOf = (plan: PlanRecord) => {
    if (
      isWorkloadTarget(plan.target) ||
      isDrillTarget(plan.target) ||
      isMountTarget(plan.target) ||
      isStackTarget(plan.target) ||
      isNetworkTarget(plan.target) ||
      isIacTarget(plan.target) ||
      isExtTarget(plan.target) ||
      isHostCommandTarget(plan.target) ||
      isNodeTarget(plan.target) ||
      isCertRenewalTarget(plan.target) ||
      isDiscoveryTarget(plan.target) ||
      plan.vmid === null
    ) {
      throw new Error(`plan ${plan.id} is not a VM plan`);
    }
    return { target: plan.target, vmid: plan.vmid };
  };

  return {
    noun: "VM",
    owns: (action) => action === DISK_GROW_ACTION,

    async plan(input: PlanInput): Promise<PlannedChange> {
      const vmid = input.vmid;
      if (vmid === undefined || !Number.isInteger(vmid) || vmid < 1) {
        throw new GateError("bad-input", "vmid must be a positive integer");
      }
      const raw = input.params ?? {};
      const disk = raw.disk;
      const size = raw.newSizeGiB;
      if (typeof disk !== "string" || disk.length === 0 || disk.length > 40) {
        throw new GateError("bad-input", "disk must be the name of a disk, for example scsi0");
      }
      if (typeof size !== "number" || !Number.isInteger(size) || size < 1) {
        throw new GateError("bad-input", "newSizeGiB must be a whole number of GiB, at least 1");
      }
      const caps = hypervisor.capabilities();
      if (caps.resizeDisk !== true || caps.resources !== true) {
        throw new GateError(
          "unsupported",
          `${DISK_GROW_ACTION} is not supported by the ${adapter} adapter`,
        );
      }
      const vm = await deps.locate(vmid);
      const res = await deps.hv(() =>
        hypervisor.vmResources ? hypervisor.vmResources(vm.ref) : Promise.resolve(null),
      );
      if (res === null) {
        throw new GateError(
          "unsupported",
          `${DISK_GROW_ACTION} is not supported by the ${adapter} adapter`,
        );
      }
      const current = res.disks.find((d) => d.id === disk);
      if (!current) {
        throw new GateError("precheck-failed", `this VM has no disk named ${disk}`);
      }
      if (size <= current.sizeGiB) {
        throw new GateError(
          "vm.disk_shrink",
          `disk ${disk} is ${current.sizeGiB} GiB; a disk can only be grown, so ${size} GiB is refused`,
          { disk, currentGiB: current.sizeGiB, requestedGiB: size },
        );
      }
      if (deps.ceilingGiB !== undefined && size > deps.ceilingGiB) {
        throw new GateError(
          "vm.disk_ceiling",
          `${size} GiB is above the configured disk ceiling of ${deps.ceilingGiB} GiB`,
          { ceilingGiB: deps.ceilingGiB, requestedGiB: size },
        );
      }
      const counter = await kit.ensureCounter(deps.counter(vmid));
      const params = { disk, newSizeGiB: size, fromSizeGiB: current.sizeGiB };
      return {
        target: { adapter, node: vm.ref.node, vmid: vm.ref.vmid, name: vm.name },
        vmid: vm.ref.vmid,
        params,
        steps: [newStep(0, DISK_GROW_ACTION, { disk, newSizeGiB: size })],
        fingerprint: captureFingerprint(vm, counter, null),
        destructive: false,
        brief: {
          title: `Grow disk ${disk} of ${vm.name}`,
          sentence: `Grows the virtual disk ${disk} of ${vm.name} from ${current.sizeGiB} GiB to ${size} GiB.`,
          facts: [
            { label: "VM", value: vm.name, detail: `VM ${vm.ref.vmid}` },
            { label: "Disk", value: disk },
            { label: "Size", value: `${current.sizeGiB} GiB to ${size} GiB` },
            {
              label: "Not done for you",
              value: "The partition and the filesystem inside the guest are not resized",
            },
            { label: "Cannot be undone", value: "A disk cannot be shrunk again" },
          ],
        },
        expectedResult:
          `Disk ${disk} of VM ${vm.name} (${vm.ref.vmid}) grows from ${current.sizeGiB} GiB to ${size} GiB. ` +
          "Only the virtual disk grows: the partition table and the guest filesystem are not resized, " +
          "so grow them inside the guest afterwards. A disk cannot be shrunk again.",
      };
    },

    counterOf: (plan) => deps.counter(vmOf(plan).vmid),

    async currentFingerprint(plan) {
      const { target, vmid } = vmOf(plan);
      const vm = await deps.hv(() => hypervisor.getVm({ node: target.node, vmid: target.vmid }));
      if (!vm) return null;
      return captureFingerprint(vm, await kit.readCounter(deps.counter(vmid)), null);
    },

    driftFields: (planned, current) =>
      driftFields(planned as Fingerprint, current as Fingerprint | null),

    runStep: (plan, step) =>
      deps.follow(plan, step, (ref, credential) => {
        const p = step.params as { disk: string; newSizeGiB: number };
        if (!hypervisor.resizeDisk) {
          throw new GateError("unsupported", `${DISK_GROW_ACTION} is not supported`);
        }
        return credential
          ? hypervisor.resizeDisk(ref, p.disk, p.newSizeGiB, { credential })
          : hypervisor.resizeDisk(ref, p.disk, p.newSizeGiB);
      }),
  };
};
