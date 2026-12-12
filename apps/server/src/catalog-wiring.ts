// Service-catalog wiring (spec 046, T009): builds the catalog port named by the configuration, the
// catalog service over it, and the coverage service that joins it with the runtime inventory, the
// health service and the backup service. The core sees only ServiceCatalogPort. Unset configuration
// builds nothing and the feature is absent (the routes answer empty, the operations are left out).
import { createAkashicCatalog } from "@infra-plane/catalog-akashic";
import { createFileCatalog, demoCatalogEntries } from "@infra-plane/catalog-file";
import {
  type BackupService,
  type CatalogService,
  type CoverageService,
  createCatalogService,
  createCoverageService,
  type ExpiryService,
  type HealthService,
  type InboxService,
  type RuntimeInventoryService,
  type ServiceCatalogPort,
} from "@infra-plane/core";
import { type AkashicClient, createAkashicClient, ToolFailure } from "@infra-plane/source-akashic";
import type { Config } from "./config.js";

export interface CatalogWiringOptions {
  readonly clock: () => Date;
  /** Workloads for the Image-pinned and Log-capped columns. Absent: those columns are left out. */
  readonly runtime?: RuntimeInventoryService;
  /** Checks for the Monitored column. Absent: the column is left out. */
  readonly health?: HealthService;
  /** The Inbox for the Needs you column. Absent: the column is left out. */
  readonly inbox?: InboxService;
  /** Backup state for the Backed up and Restore-tested columns. */
  readonly backups?: BackupService;
  /** Expiry readings for the Expiry column (spec 065). Absent: the column is left out. */
  readonly expiry?: ExpiryService;
  /** Test seam: the shared Akashic connection instead of one opened from the configuration. */
  readonly akashicClient?: AkashicClient;
}

export interface BuiltCatalog {
  readonly catalog: CatalogService;
  readonly coverage: CoverageService;
}

const AKASHIC_REF = /^akashic:(.+)$/;
const DOC_DEADLINE_MS = 5000;

/** Wraps coverage so `akashic:<id>` doc refs are looked up in Akashic before each matrix is built. */
const withAkashicDocs = (
  catalog: CatalogService,
  client: AkashicClient,
  options: CatalogWiringOptions & { readonly health?: HealthService },
): CoverageService => {
  // One answer per ref for one catalog read (`readAt`); a lookup that failed is not remembered.
  let readAtKey: number | null = null;
  let known = new Map<string, boolean>();
  const lookup = async (id: string): Promise<boolean | null> => {
    try {
      await client.call(
        "get_knowledge",
        { id },
        new Date(options.clock().getTime() + DOC_DEADLINE_MS),
      );
      return true;
    } catch (err) {
      return err instanceof ToolFailure && /not found/i.test(err.message) ? false : null;
    }
  };
  const inner = createCoverageService({
    catalog,
    clock: options.clock,
    ...(options.health ? { health: options.health } : {}),
    ...(options.backups ? { backups: options.backups } : {}),
    ...(options.runtime ? { runtime: options.runtime } : {}),
    ...(options.inbox ? { inbox: options.inbox } : {}),
    ...(options.expiry ? { expiry: options.expiry } : {}),
    docResolves: (ref) => {
      const m = AKASHIC_REF.exec(ref);
      if (m) return known.get(m[1] as string) === true;
      return /^https?:\/\/\S+$/.test(ref);
    },
  });
  return {
    async get() {
      const snapshot = await catalog.list();
      const key = snapshot.readAt?.getTime() ?? null;
      if (key !== readAtKey) {
        readAtKey = key;
        known = new Map();
      }
      const ids = new Set<string>();
      for (const e of snapshot.entries) {
        for (const d of e.docs) {
          const m = AKASHIC_REF.exec(d.ref);
          if (m && !known.has(m[1] as string)) ids.add(m[1] as string);
        }
      }
      await Promise.all(
        [...ids].map(async (id) => {
          const found = await lookup(id);
          if (found !== null) known.set(id, found);
        }),
      );
      return inner.get();
    },
  };
};

/** The catalog and coverage services for the configuration, or null when no catalog is configured. */
export const buildCatalog = (
  config: Config,
  options: CatalogWiringOptions,
): BuiltCatalog | null => {
  const cc = config.catalog;
  if (cc === null) return null;
  let port: ServiceCatalogPort;
  let client: AkashicClient | null = null;
  if (cc.source === "fake") {
    // Demo only: an in-memory catalog seeded with the demo services (the fake runtime's stacks).
    port = createFileCatalog({
      name: "demo",
      path: null,
      seed: demoCatalogEntries(),
      clock: options.clock,
    });
  } else if (cc.source === "file") {
    port = createFileCatalog({ name: "catalog-file", path: cc.file, clock: options.clock });
  } else {
    if (!config.akashic) {
      throw new Error("IP_CATALOG=akashic needs IP_AKASHIC_URL");
    }
    client =
      options.akashicClient ??
      createAkashicClient({ url: config.akashic.url, token: config.akashic.token });
    port = createAkashicCatalog({ name: "akashic", client });
  }
  const catalog = createCatalogService(port, { clock: options.clock });
  const coverage = client
    ? withAkashicDocs(catalog, client, options)
    : buildCoverage(catalog, options);
  return { catalog, coverage };
};

/** Coverage over a catalog service that was built elsewhere (tests, or a deployment's own wiring). */
export const buildCoverage = (
  catalog: CatalogService,
  options: CatalogWiringOptions,
): CoverageService =>
  createCoverageService({
    catalog,
    clock: options.clock,
    ...(options.health ? { health: options.health } : {}),
    ...(options.backups ? { backups: options.backups } : {}),
    ...(options.runtime ? { runtime: options.runtime } : {}),
    ...(options.inbox ? { inbox: options.inbox } : {}),
    ...(options.expiry ? { expiry: options.expiry } : {}),
  });
