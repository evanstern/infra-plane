// Demo data for the fake mount probe (spec 060 quickstart): three client mounts on the demo VMs
// 9001 and 9002 (hypervisor-fake), against the shares of the demo storage (storage-fake). Names are
// placeholders (ADR-0002).
import { createFakeMountProbe, type FakeMountProbe } from "./probe.js";

export interface DemoDeclaredMount {
  readonly host: string;
  readonly vm: number;
  readonly mountPoint: string;
  /** `<instance>/<share>`. */
  readonly share: string;
  readonly mode: "rw" | "ro";
  readonly probe: string;
}

export interface DemoMounts {
  readonly probe: FakeMountProbe;
  /** The declared client mounts, as the deployment file would list them. */
  readonly mounts: readonly DemoDeclaredMount[];
}

export const createDemoMounts = (opts: { clock?: () => Date } = {}): DemoMounts => {
  const base = opts.clock ? { clock: opts.clock } : {};
  const probe = createFakeMountProbe({
    ...base,
    name: "demo-probe",
    kind: "fake",
    hosts: {
      "web-01.example.internal": [
        {
          mountPoint: "/mnt/media",
          source: "nas-a.example.internal:/volume1/media",
          fstype: "nfs4",
          state: "ok",
          actualMode: "ro",
          latencyMs: 4,
        },
        {
          mountPoint: "/mnt/backups",
          source: "nas-b.example.internal:/volume1/backups",
          fstype: "nfs4",
          state: "ok",
          latencyMs: 6,
        },
      ],
      "db-01.example.internal": [
        {
          mountPoint: "/mnt/data",
          source: "nas-a.example.internal:/volume1/data",
          fstype: "nfs4",
          state: "ok",
          latencyMs: 5,
        },
      ],
    },
  });
  return {
    probe,
    mounts: [
      {
        host: "web-01.example.internal",
        vm: 9001,
        mountPoint: "/mnt/media",
        share: "nas-a/media",
        mode: "ro",
        probe: "demo-probe",
      },
      {
        host: "web-01.example.internal",
        vm: 9001,
        mountPoint: "/mnt/backups",
        share: "nas-b/backups",
        mode: "rw",
        probe: "demo-probe",
      },
      {
        host: "db-01.example.internal",
        vm: 9002,
        mountPoint: "/mnt/data",
        share: "nas-a/data",
        mode: "rw",
        probe: "demo-probe",
      },
    ],
  };
};
