// The Firecracker machine configuration and the on-host layout of one sandbox (spec 187 D2). The
// JSON is built from plain values the adapter holds (never from caller input other than the
// limits, which are numbers) and is asserted exactly in the tests.
export const FIRECRACKER_DOC = "docs/sandbox/firecracker.md";
export const FIRECRACKER_KIND = "firecracker";
/** The marker file every sandbox directory carries; `listLeftovers` finds sandboxes by it. */
export const MARKER_FILE = "infra-plane-sandbox";
/** The vsock port the guest agent listens on. */
export const AGENT_PORT = 5000;
/** The guest context id every microVM gets (the host's own is 2). */
export const GUEST_CID = 3;
export const BOOT_ARGS = "console=ttyS0 reboot=k panic=1 pci=off";

export interface VmConfigInput {
  readonly kernelPath: string;
  readonly rootfsPath: string;
  readonly scratchPath: string;
  readonly udsPath: string;
  readonly cpu: number;
  readonly memoryMb: number;
}

/** The `--config-file` JSON: no network interfaces, rootfs read-only, scratch read-write. */
export const buildVmConfig = (i: VmConfigInput): string =>
  `${JSON.stringify(
    {
      "boot-source": { kernel_image_path: i.kernelPath, boot_args: BOOT_ARGS },
      drives: [
        {
          drive_id: "rootfs",
          path_on_host: i.rootfsPath,
          is_root_device: true,
          is_read_only: true,
        },
        {
          drive_id: "scratch",
          path_on_host: i.scratchPath,
          is_root_device: false,
          is_read_only: false,
        },
      ],
      "machine-config": { vcpu_count: i.cpu, mem_size_mib: i.memoryMb },
      vsock: { guest_cid: GUEST_CID, uds_path: i.udsPath },
    },
    null,
    2,
  )}\n`;

export interface SandboxLayout {
  /** `<workdir>/<id>`: holds the marker and the pid record; removed on close. */
  readonly dir: string;
  readonly marker: string;
  /** Where the adapter records the VMM's pid. */
  readonly pidRecord: string;
  /** The directory the VMM sees as its files (the jail's root with jailer). */
  readonly root: string;
  /** Host paths. */
  readonly hostConfig: string;
  readonly hostKernel: string;
  readonly hostRootfs: string;
  readonly hostScratch: string;
  readonly hostUds: string;
  /** Paths as the VMM sees them (inside the chroot with jailer). */
  readonly vmKernel: string;
  readonly vmRootfs: string;
  readonly vmScratch: string;
  readonly vmUds: string;
  readonly vmConfig: string;
  /** The pid file the jailer leaves in the chroot (jailer only). */
  readonly jailerPidFile: string;
  readonly chrootBase: string;
}

const baseName = (p: string): string => p.slice(p.lastIndexOf("/") + 1);

export const layoutOf = (o: {
  readonly workdir: string;
  readonly id: string;
  readonly kernel: string;
  readonly bin: string;
  readonly useJailer: boolean;
}): SandboxLayout => {
  const dir = `${o.workdir}/${o.id}`;
  const chrootBase = `${dir}/jail`;
  const root = o.useJailer ? `${chrootBase}/${baseName(o.bin)}/${o.id}/root` : `${dir}/root`;
  const inside = (name: string): string => (o.useJailer ? `/${name}` : `${root}/${name}`);
  return {
    dir,
    marker: `${dir}/${MARKER_FILE}`,
    pidRecord: `${dir}/pid`,
    root,
    hostConfig: `${root}/config.json`,
    hostKernel: o.useJailer ? `${root}/kernel` : o.kernel,
    hostRootfs: `${root}/rootfs.ext4`,
    hostScratch: `${root}/scratch.ext4`,
    hostUds: `${root}/v.sock`,
    vmKernel: o.useJailer ? "/kernel" : o.kernel,
    vmRootfs: inside("rootfs.ext4"),
    vmScratch: inside("scratch.ext4"),
    vmUds: inside("v.sock"),
    vmConfig: inside("config.json"),
    jailerPidFile: `${root}/${baseName(o.bin)}.pid`,
    chrootBase,
  };
};
