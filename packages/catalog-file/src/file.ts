// File catalog adapter (ADR-0028, spec 046): the service catalog in one file, for tests and the demo.
// The file holds `{ "services": [ ... ] }` as JSON, which is a subset of YAML 1.2 (see the spec's
// deviations: no YAML parser is a dependency of this repository). Writes go to a temporary file in
// the same directory and are renamed over the target, so a reader never sees a half-written file.
// With `path: null` the catalog lives in memory.
import { randomBytes } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import {
  type CatalogEntry,
  type CatalogEntryInput,
  type CatalogList,
  PortError,
  parseCatalogRecord,
  type ServiceCatalogPort,
  toCatalogRecord,
  validateCatalogInput,
} from "@infra-plane/core";

export interface FileCatalogOptions {
  /** The source name from configuration. */
  readonly name: string;
  /** The catalog file, or null to keep the catalog in memory. */
  readonly path: string | null;
  /** Refuse writes (`capabilities().write` is false). */
  readonly readOnly?: boolean;
  /** Unreachable instead of empty when the file is missing. */
  readonly mustExist?: boolean;
  /** Entries a fresh, empty catalog starts with (version 1). */
  readonly seed?: readonly CatalogEntryInput[];
  readonly clock?: () => Date;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

export const createFileCatalog = (options: FileCatalogOptions): ServiceCatalogPort => {
  const clock = options.clock ?? (() => new Date());
  const path = options.path;
  let memory: unknown[] | null = null;
  let tail: Promise<unknown> = Promise.resolve();

  const seedRecords = (): unknown[] =>
    (options.seed ?? []).map((e) =>
      toCatalogRecord({
        ...e,
        version: 1,
        updatedAt: clock(),
        updatedBy: null,
        sourceId: e.name,
      }),
    );

  const load = async (): Promise<unknown[]> => {
    if (path === null) {
      memory ??= seedRecords();
      return memory;
    }
    let text: string;
    try {
      text = await readFile(path, "utf8");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT" && !options.mustExist) {
        return seedRecords();
      }
      throw new PortError("Unreachable", "the catalog file cannot be read", { cause: err });
    }
    let doc: unknown;
    try {
      doc = JSON.parse(text);
    } catch (err) {
      throw new PortError("Invalid", "the catalog file is not a catalog (expected JSON)", {
        cause: err,
      });
    }
    if (!isRecord(doc) || !Array.isArray(doc.services)) {
      throw new PortError("Invalid", "the catalog file has no services list");
    }
    return doc.services as unknown[];
  };

  const save = async (services: unknown[]): Promise<void> => {
    if (path === null) {
      memory = services;
      return;
    }
    const tmp = join(dirname(path), `.${basename(path)}.${randomBytes(6).toString("hex")}.tmp`);
    try {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(tmp, `${JSON.stringify({ services }, null, 2)}\n`, { mode: 0o600 });
      await rename(tmp, path);
    } catch (err) {
      await rm(tmp, { force: true }).catch(() => undefined);
      throw new PortError("Unreachable", "the catalog file cannot be written", { cause: err });
    }
  };

  /** Splits raw records into entries, unreadable ones and names held more than once. */
  const classify = (raw: unknown[]): CatalogList => {
    const parsed: { entry: CatalogEntry; index: number }[] = [];
    const unreadable: CatalogList["unreadable"] = [];
    raw.forEach((r, index) => {
      const p = parseCatalogRecord(r);
      if (p.ok) parsed.push({ entry: p.entry, index });
      else {
        const name = isRecord(r) && typeof r.name === "string" ? r.name : `index:${index}`;
        unreadable.push({ sourceId: name, reason: p.reason });
      }
    });
    const counts = new Map<string, number>();
    for (const { entry } of parsed) counts.set(entry.name, (counts.get(entry.name) ?? 0) + 1);
    const entries: CatalogEntry[] = [];
    for (const { entry, index } of parsed) {
      if ((counts.get(entry.name) ?? 0) > 1) {
        unreadable.push({ sourceId: `${entry.name}#${index}`, reason: "duplicate name" });
      } else entries.push(entry);
    }
    return { entries, unreadable };
  };

  const checkDeadline = (deadline: Date) => {
    if (deadline.getTime() <= Date.now()) {
      throw new PortError("Unreachable", "the catalog call passed its deadline");
    }
  };

  /** Writes are serialized so two puts in one process never lose each other. */
  const exclusive = <T>(fn: () => Promise<T>): Promise<T> => {
    const run = tail.then(fn, fn);
    tail = run.catch(() => undefined);
    return run;
  };

  return {
    name: options.name,
    kind: "file",
    capabilities: () => ({ write: !options.readOnly }),

    async list(deadline) {
      checkDeadline(deadline);
      return classify(await load());
    },

    async get(name, deadline) {
      checkDeadline(deadline);
      return classify(await load()).entries.find((e) => e.name === name) ?? null;
    },

    put(input, expectedVersion, actor, deadline) {
      if (options.readOnly) {
        return Promise.reject(new PortError("Unsupported", "this catalog is read-only"));
      }
      return exclusive(async () => {
        checkDeadline(deadline);
        validateCatalogInput(input);
        const raw = await load();
        const holders = raw.filter((r) => isRecord(r) && r.name === input.name);
        if (holders.length > 1) {
          throw new PortError("Conflict", "the catalog holds this name more than once");
        }
        const current = classify(holders).entries[0] ?? null;
        if (holders.length === 1 && current === null) {
          throw new PortError("Conflict", "the stored entry cannot be read");
        }
        if (expectedVersion === null && current) {
          throw new PortError("Exists", "a service with this name exists");
        }
        if (expectedVersion !== null) {
          if (!current) throw new PortError("NotFound", "no service with this name");
          if (current.version !== expectedVersion) {
            throw new PortError("Conflict", "the service changed since it was read");
          }
        }
        const stored: CatalogEntry = {
          ...input,
          dependsOn: input.dependsOn ?? [],
          version: (current?.version ?? 0) + 1,
          updatedAt: clock(),
          updatedBy: actor,
          sourceId: current?.sourceId ?? input.name,
        };
        const record = toCatalogRecord(stored);
        const next = current
          ? raw.map((r) => (isRecord(r) && r.name === input.name ? record : r))
          : [...raw, record];
        await save(next);
        return stored;
      });
    },
  };
};
