// The archive folder as a drill reads it (spec 082): the same layout the archive backup source
// reads, `<dir>/<service>/<file>` with an optional `<file>.sha256` sidecar. `describe` serves the
// size and the sidecar's hash; `open` streams the bytes. It never writes.
import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import type { DrillArchiveStore } from "@infra-plane/core";

const NAME = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,200}$/;
const SIDECAR_MAX_BYTES = 4096;

export const createLocalArchiveStore = (dir: string): DrillArchiveStore => {
  const pathOf = (service: string, file: string): string | null =>
    NAME.test(service) && NAME.test(file) ? join(dir, service, file) : null;
  return {
    async describe(service, file) {
      const path = pathOf(service, file);
      if (path === null) return null;
      try {
        const info = await stat(path);
        if (!info.isFile()) return null;
        const side = await stat(`${path}.sha256`);
        if (!side.isFile() || side.size > SIDECAR_MAX_BYTES) return null;
        const text = await readFile(`${path}.sha256`, "utf8");
        const first = text.split(/\r?\n/).find((l) => l.trim() !== "") ?? "";
        const m = /^([0-9a-fA-F]{64})\s+\*?(.+?)\s*$/.exec(first);
        if (!m || m[2] !== file) return null;
        return { sizeBytes: info.size, sha256: (m[1] ?? "").toLowerCase() };
      } catch {
        return null;
      }
    },
    open(service, file) {
      const path = pathOf(service, file);
      if (path === null) throw new Error("not an archive of the archive folder");
      return createReadStream(path);
    },
  };
};
