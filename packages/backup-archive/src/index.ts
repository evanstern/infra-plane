// Backup source over a directory of archives (spec 030, research R4). It imports the core only.
// Layout: <root>/<service>/<archive>, with an optional <archive>.sha256 sidecar holding
// "<hex>  <filename>". The adapter opens files for reading only; it never writes to the root.
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import {
  type BackupSourceCapabilities,
  type BackupSourcePort,
  PortError,
  type SourceBackup,
  type SubjectKey,
} from "@infra-plane/core";

export interface ArchiveBackupSourceOptions {
  /** Stable name shown to the operator, from configuration. */
  readonly name: string;
  /** Root directory, one folder per service. */
  readonly root: string;
  /** Bytes one listing pass may start hashing. Default 2 GiB. Checked between files only. */
  readonly verifyBytesPerPass?: number;
  readonly clock?: () => Date;
  /** A file modified more recently than this is still being written. Default 60 s. */
  readonly inProgressWindowMs?: number;
}

export const DEFAULT_VERIFY_BYTES_PER_PASS = 2 * 1024 ** 3;
const DEFAULT_IN_PROGRESS_WINDOW_MS = 60_000;
const SIDECAR_SUFFIX = ".sha256";
const SIDECAR_MAX_BYTES = 4096;

const CAPABILITIES: BackupSourceCapabilities = {
  verification: "checksum",
  reportsFailedRuns: false,
};

interface CacheEntry {
  readonly size: number;
  readonly mtimeMs: number;
  readonly hex: string;
  readonly checkedAt: Date;
}

type Sidecar =
  | { kind: "missing" }
  | { kind: "malformed"; reason: string }
  | { kind: "ok"; hex: string };

const fsError = (err: unknown, what: string): PortError => {
  const code = (err as { code?: unknown }).code;
  if (code === "EACCES" || code === "EPERM")
    return new PortError("Forbidden", `${what}: permission denied`);
  return new PortError(
    "Unreachable",
    `${what}: ${typeof code === "string" ? code : "cannot be read"}`,
  );
};

const hashFile = (path: string): Promise<string> =>
  new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    const stream = createReadStream(path, { flags: "r" });
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("error", reject);
    stream.on("end", () => resolve(hash.digest("hex")));
  });

const readSidecar = async (path: string, archive: string): Promise<Sidecar> => {
  let text: string;
  try {
    const info = await stat(path);
    if (!info.isFile()) return { kind: "missing" };
    if (info.size > SIDECAR_MAX_BYTES) return { kind: "malformed", reason: "sidecar is too large" };
    const chunks: Buffer[] = [];
    for await (const c of createReadStream(path, { flags: "r" })) chunks.push(c as Buffer);
    text = Buffer.concat(chunks).toString("utf8");
  } catch (err) {
    if ((err as { code?: unknown }).code === "ENOENT") return { kind: "missing" };
    return { kind: "malformed", reason: "sidecar cannot be read" };
  }
  const line = text.split(/\r?\n/).find((l) => l.trim() !== "");
  const match = line === undefined ? null : /^([0-9a-fA-F]{64})\s+\*?(.+?)\s*$/.exec(line);
  if (!match) return { kind: "malformed", reason: "sidecar is not '<sha256 hex>  <filename>'" };
  if (match[2] !== archive) {
    return { kind: "malformed", reason: "sidecar names a different file" };
  }
  return { kind: "ok", hex: (match[1] ?? "").toLowerCase() };
};

export const createArchiveBackupSource = (opts: ArchiveBackupSourceOptions): BackupSourcePort => {
  const clock = opts.clock ?? (() => new Date());
  const budget = opts.verifyBytesPerPass ?? DEFAULT_VERIFY_BYTES_PER_PASS;
  const window = opts.inProgressWindowMs ?? DEFAULT_IN_PROGRESS_WINDOW_MS;
  const cache = new Map<string, CacheEntry>();

  const listBackups = async (deadline: Date): Promise<SourceBackup[]> => {
    let folders: string[];
    try {
      folders = (await readdir(opts.root, { withFileTypes: true }))
        .filter((e) => e.isDirectory() && !e.name.startsWith("."))
        .map((e) => e.name)
        .sort();
    } catch (err) {
      throw fsError(err, "archive root");
    }

    const out: SourceBackup[] = [];
    const seen = new Set<string>();
    let hashed = 0;

    for (const folder of folders) {
      let names: string[];
      try {
        names = (await readdir(join(opts.root, folder), { withFileTypes: true }))
          .filter((e) => e.isFile() && !e.name.startsWith(".") && !e.name.endsWith(SIDECAR_SUFFIX))
          .map((e) => e.name)
          .sort();
      } catch (err) {
        throw fsError(err, `archive folder ${folder}`);
      }
      for (const name of names) {
        const path = join(opts.root, folder, name);
        let info: Awaited<ReturnType<typeof stat>>;
        try {
          info = await stat(path);
        } catch {
          continue; // removed between the listing and the stat
        }
        const base = {
          id: `${folder}/${name}`,
          subject: `service:${folder}` as SubjectKey,
          at: new Date(info.mtimeMs),
          sizeBytes: info.size,
        };
        seen.add(path);

        if (clock().getTime() - info.mtimeMs < window) {
          out.push({
            ...base,
            outcome: "in-progress",
            verification: {
              state: "pending",
              reason: "the file is still being written",
              checkedAt: null,
            },
          });
          continue;
        }

        const sidecar = await readSidecar(`${path}${SIDECAR_SUFFIX}`, name);
        if (sidecar.kind !== "ok") {
          out.push({
            ...base,
            outcome: "ok",
            verification: {
              state: "unverified",
              reason: sidecar.kind === "missing" ? "no checksum sidecar" : sidecar.reason,
              checkedAt: null,
            },
          });
          continue;
        }

        let entry = cache.get(path);
        if (entry && (entry.size !== info.size || entry.mtimeMs !== info.mtimeMs))
          entry = undefined;
        if (!entry) {
          // The budget and the deadline are checked here, between files, never inside one.
          if (hashed >= budget || clock().getTime() >= deadline.getTime()) {
            out.push({
              ...base,
              outcome: "ok",
              verification: {
                state: "pending",
                reason: "waiting for a later pass to be checked",
                checkedAt: null,
              },
            });
            continue;
          }
          hashed += info.size;
          try {
            const hex = await hashFile(path);
            const after = await stat(path);
            if (after.size !== info.size || after.mtimeMs !== info.mtimeMs) {
              out.push({
                ...base,
                at: new Date(after.mtimeMs),
                sizeBytes: after.size,
                outcome: "in-progress",
                verification: {
                  state: "pending",
                  reason: "the file changed while it was read",
                  checkedAt: null,
                },
              });
              continue;
            }
            entry = { size: info.size, mtimeMs: info.mtimeMs, hex, checkedAt: clock() };
            cache.set(path, entry);
          } catch (err) {
            if ((err as { code?: unknown }).code === "ENOENT") continue;
            out.push({
              ...base,
              outcome: "ok",
              verification: {
                state: "unverified",
                reason: "the archive cannot be read",
                checkedAt: null,
              },
            });
            continue;
          }
        }
        out.push({
          ...base,
          outcome: "ok",
          verification:
            entry.hex === sidecar.hex
              ? { state: "verified", reason: null, checkedAt: entry.checkedAt }
              : {
                  state: "failed",
                  reason: "the archive checksum does not match its sidecar",
                  checkedAt: entry.checkedAt,
                },
        });
      }
    }
    for (const path of cache.keys()) if (!seen.has(path)) cache.delete(path);
    return out;
  };

  return { name: opts.name, kind: "archive", capabilities: () => CAPABILITIES, listBackups };
};
