// Disks of a VM configuration that a backup includes (spec 079, D4 to D6). Pure parsing.

const DISK_KEY = /^((scsi|virtio|sata|ide)\d+|efidisk0|tpmstate0)$/;
const FALSE_OPTION = new Set(["0", "no", "off", "false"]);
const UNITS: Record<string, number> = { K: 1024, M: 1024 ** 2, G: 1024 ** 3, T: 1024 ** 4 };

export interface IncludedDisk {
  key: string;
  volume: string;
  /** Bytes, or null when the value has no readable size. */
  sizeBytes: number | null;
}

/** A Proxmox size: a number with an optional K, M, G or T suffix (powers of 1024). */
export const parseSize = (text: string | undefined): number | null => {
  const m = /^(\d+(?:\.\d+)?)([KMGT])?$/.exec(text ?? "");
  if (m === null) return null;
  return Math.round(Number(m[1]) * (m[2] === undefined ? 1 : (UNITS[m[2]] ?? 1)));
};

const parseDisk = (key: string, value: unknown): IncludedDisk | null => {
  if (typeof value !== "string") return null;
  const options = new Map<string, string>();
  let volume = "";
  for (const field of value.split(",")) {
    const eq = field.indexOf("=");
    if (eq < 0) {
      if (volume === "") volume = field;
    } else options.set(field.slice(0, eq), field.slice(eq + 1));
  }
  volume = options.get("file") ?? volume;
  if (options.get("media") === "cdrom" || volume === "none" || volume === "") return null;
  if (FALSE_OPTION.has((options.get("backup") ?? "").toLowerCase())) return null;
  return { key, volume, sizeBytes: parseSize(options.get("size")) };
};

/** The disks that a backup of this configuration includes, in key order. */
export const includedDisks = (config: Record<string, unknown>): IncludedDisk[] =>
  Object.keys(config)
    .filter((k) => DISK_KEY.test(k))
    .sort()
    .flatMap((k) => parseDisk(k, config[k]) ?? []);

/** A volume that starts with "/" is a physical disk or a raw path. */
export const isPhysical = (disk: IncludedDisk): boolean => disk.volume.startsWith("/");
