// Disks of a VM configuration that a backup includes (spec 079, D4 to D6). Pure parsing.

import type { VmBackupDisk } from "@infra-plane/core";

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

interface ParsedDisk {
  key: string;
  volume: string;
  options: Map<string, string>;
}

const parseAny = (key: string, value: unknown): ParsedDisk | null => {
  if (typeof value !== "string") return null;
  const options = new Map<string, string>();
  let volume = "";
  for (const field of value.split(",")) {
    const eq = field.indexOf("=");
    if (eq < 0) {
      if (volume === "") volume = field;
    } else options.set(field.slice(0, eq), field.slice(eq + 1));
  }
  return { key, volume: options.get("file") ?? volume, options };
};

const backupOptionOf = (d: ParsedDisk): "on" | "off" | null => {
  const raw = d.options.get("backup");
  if (raw === undefined) return null;
  return FALSE_OPTION.has(raw.toLowerCase()) ? "off" : "on";
};

const isIncluded = (d: ParsedDisk): boolean =>
  !(d.options.get("media") === "cdrom" || d.volume === "none" || d.volume === "") &&
  backupOptionOf(d) !== "off";

const parseDisk = (key: string, value: unknown): IncludedDisk | null => {
  const d = parseAny(key, value);
  if (d === null || !isIncluded(d)) return null;
  return { key, volume: d.volume, sizeBytes: parseSize(d.options.get("size")) };
};

/**
 * Every disk key of the configuration with what a backup does with it (spec 081 D4). The volume
 * is read here and never leaves: a device path holds a serial number, so the facts carry only
 * whether the volume is physical.
 */
export const backupDiskFacts = (config: Record<string, unknown>): VmBackupDisk[] =>
  Object.keys(config)
    .filter((k) => DISK_KEY.test(k))
    .sort()
    .flatMap((k): VmBackupDisk[] => {
      const d = parseAny(k, config[k]);
      if (d === null) return [];
      return [
        {
          key: k,
          sizeBytes: parseSize(d.options.get("size")),
          included: isIncluded(d),
          backupOption: backupOptionOf(d),
          physical: d.volume.startsWith("/"),
        },
      ];
    });

/** The disks that a backup of this configuration includes, in key order. */
export const includedDisks = (config: Record<string, unknown>): IncludedDisk[] =>
  Object.keys(config)
    .filter((k) => DISK_KEY.test(k))
    .sort()
    .flatMap((k) => parseDisk(k, config[k]) ?? []);

/** A volume that starts with "/" is a physical disk or a raw path. */
export const isPhysical = (disk: IncludedDisk): boolean => disk.volume.startsWith("/");
