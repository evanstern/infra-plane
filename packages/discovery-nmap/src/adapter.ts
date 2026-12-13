// The nmap scan adapter (spec 129 R3, ADR-0120): runs a configured `nmap` binary over one subnet and
// parses its XML. It refuses a subnet outside its allow list and one larger than the configured
// maximum (a /22 unless raised): those are Forbidden before anything is sent. The command line is an
// argument list, never a shell string; the runner is injected so tests run no nmap. Unprivileged
// scans only: `-sn` for ping, `-sT` for TCP connects (no raw sockets, no root).
import { execFile } from "node:child_process";
import {
  cidrWithin,
  type DiscoveryPort,
  PortError,
  parseCidr,
  type ScanProbeKind,
  type Sighting,
} from "@infra-plane/core";
import { parseNmapXml } from "./parse.js";

/** Runs the binary with the arguments; resolves its stdout and exit code. Rejects when it cannot start. */
export type NmapRunner = (
  binary: string,
  args: readonly string[],
  timeoutMs: number,
) => Promise<{ readonly stdout: string; readonly code: number }>;

export const execRunner: NmapRunner = (binary, args, timeoutMs) =>
  new Promise((resolve, reject) => {
    execFile(
      binary,
      [...args],
      { timeout: timeoutMs, maxBuffer: 32 * 1024 * 1024 },
      (err, stdout) => {
        if (err && (err as NodeJS.ErrnoException).code === "ENOENT") return reject(err);
        const code = err
          ? typeof (err as { code?: unknown }).code === "number"
            ? (err as { code: number }).code
            : 1
          : 0;
        resolve({ stdout, code });
      },
    );
  });

export interface NmapDiscoveryOptions {
  readonly instance: string;
  /** The binary; default `nmap` on the PATH. */
  readonly binary?: string;
  /** The subnets a scan may cover; anything else is Forbidden. */
  readonly allow: readonly string[];
  /** The smallest prefix length a scan may cover; default 22. */
  readonly maxPrefix?: number;
  /** Ports a `tcp-top` probe tries. Default 22, 80, 443, 8080. */
  readonly ports?: readonly number[];
  readonly timeoutSec?: number;
  readonly runner?: NmapRunner;
  readonly clock?: () => Date;
}

const DEFAULT_PORTS = [22, 80, 443, 8080];

export const createNmapDiscovery = (opts: NmapDiscoveryOptions): DiscoveryPort => {
  const binary = opts.binary ?? "nmap";
  const runner = opts.runner ?? execRunner;
  const clock = opts.clock ?? (() => new Date());
  const maxPrefix = opts.maxPrefix ?? 22;
  const ports = opts.ports ?? DEFAULT_PORTS;
  const timeoutMs = (opts.timeoutSec ?? 300) * 1000;

  const run = async (args: readonly string[], source: string): Promise<Sighting[]> => {
    let res: Awaited<ReturnType<NmapRunner>>;
    try {
      res = await runner(binary, args, timeoutMs);
    } catch {
      throw new PortError("Unreachable", "the scan binary could not be started");
    }
    if (res.code !== 0)
      throw new PortError("Unreachable", `the scan binary exited with code ${res.code}`);
    return parseNmapXml(res.stdout, source, clock());
  };

  return {
    instance: opts.instance,
    kind: "scan-nmap",
    known: false,
    capabilities: () => ({ passive: false, scan: true }),
    async observe() {
      throw new PortError("Unsupported", "the nmap adapter scans only when a plan says so");
    },
    async scan(subnet: string, probes: readonly ScanProbeKind[], deadline: Date) {
      if (deadline.getTime() <= Date.now())
        throw new PortError("Unreachable", "the deadline passed");
      const cidr = parseCidr(subnet);
      if (cidr === null || probes.length === 0)
        throw new PortError("Invalid", "a subnet and at least one probe are needed");
      if (!opts.allow.some((a) => cidrWithin(subnet, a))) {
        throw new PortError("Forbidden", "that subnet is not on the scan allow list");
      }
      if (cidr.prefix < maxPrefix) {
        throw new PortError(
          "Forbidden",
          `that subnet is larger than a /${maxPrefix}, the largest this adapter scans`,
        );
      }
      const found = new Map<string, Sighting>();
      const merge = (list: readonly Sighting[]): void => {
        for (const s of list) {
          const key = s.ip ?? s.mac ?? "";
          const prev = found.get(key);
          if (!prev) {
            found.set(key, s);
            continue;
          }
          const ports = s.ports ?? prev.ports;
          found.set(key, {
            ...prev,
            mac: s.mac ?? prev.mac,
            hostname: s.hostname ?? prev.hostname,
            vendor: s.vendor ?? prev.vendor,
            ...(ports !== undefined ? { ports } : {}),
          });
        }
      };
      if (probes.includes("ping")) merge(await run(["-sn", "-oX", "-", subnet], opts.instance));
      if (probes.includes("tcp-top")) {
        merge(
          await run(["-sT", "--open", "-p", ports.join(","), "-oX", "-", subnet], opts.instance),
        );
      }
      return [...found.values()];
    },
  };
};
