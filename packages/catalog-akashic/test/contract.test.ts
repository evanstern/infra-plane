import type { CatalogEntry } from "@infra-plane/core";
import { serviceCatalogContract } from "@infra-plane/core/test/contract";
import { CATALOG_TAG, createAkashicCatalog, renderEntryBody, serviceTag } from "../src/index.js";
import { startFakeAkashic } from "./server.js";

const sample = (name: string, version = 1): CatalogEntry => ({
  name,
  displayName: null,
  purpose: "Seeded by hand.",
  placement: null,
  docs: [],
  backup: null,
  notes: "",
  version,
  updatedAt: new Date("2026-01-01T00:00:00.000Z"),
  updatedBy: null,
  sourceId: null,
});

serviceCatalogContract("catalog-akashic over a fake MCP server", async () => {
  const fake = startFakeAkashic();
  const make = (extra: { readOnly?: boolean } = {}) =>
    createAkashicCatalog({ name: "catalog-example", transport: () => fake.transport(), ...extra });
  const port = make();
  return {
    port,
    async readOnly() {
      fake.seed({
        title: "Service: kept",
        body: renderEntryBody(sample("kept")),
        tags: [CATALOG_TAG, serviceTag("kept")],
      });
      return { port: make({ readOnly: true }), existing: "kept" };
    },
    unreachable: () =>
      createAkashicCatalog({
        name: "dead",
        transport: () => {
          throw new Error("connection refused");
        },
      }),
    async seedUnreadable() {
      return fake.seed({
        title: "Service: broken",
        body: "A note somebody wrote by hand, with no block.",
        tags: [CATALOG_TAG, serviceTag("broken")],
      });
    },
    async seedDuplicate(name) {
      for (const purpose of ["one", "two"]) {
        fake.seed({
          title: `Service: ${name}`,
          body: renderEntryBody({ ...sample(name), purpose }),
          tags: [CATALOG_TAG, serviceTag(name)],
        });
      }
    },
    cleanup: () => fake.close(),
  };
});
