import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { serviceCatalogContract } from "@infra-plane/core/test/contract";
import { createFileCatalog } from "../src/index.js";

serviceCatalogContract("catalog-file", async () => {
  const dir = await mkdtemp(join(tmpdir(), "catalog-file-"));
  const path = join(dir, "catalog.yaml");
  const port = createFileCatalog({ name: "catalog-example", path });
  return {
    port,
    async readOnly() {
      const ro = join(dir, "ro.yaml");
      await createFileCatalog({ name: "seed", path: ro }).put(
        {
          name: "kept",
          displayName: null,
          purpose: "Kept.",
          placement: null,
          docs: [],
          backup: null,
          notes: "",
        },
        null,
        null,
        new Date(Date.now() + 5000),
      );
      return {
        port: createFileCatalog({ name: "ro", path: ro, readOnly: true }),
        existing: "kept",
      };
    },
    unreachable: () =>
      createFileCatalog({ name: "dead", path: join(dir, "no", "such", "x.yaml"), mustExist: true }),
    async seedUnreadable() {
      // An entry whose fields do not parse sits beside the good ones.
      const raw = JSON.parse(await readFile(path, "utf8"));
      raw.services.push({ name: "Broken Entry", purpose: 3 });
      await writeFile(path, JSON.stringify(raw));
      return "Broken Entry";
    },
    async seedDuplicate(name) {
      const raw = JSON.parse(await readFile(path, "utf8"));
      const base = raw.services[0];
      raw.services.push({ ...base, name }, { ...base, name });
      await writeFile(path, JSON.stringify(raw));
    },
    cleanup: () => rm(dir, { recursive: true, force: true }),
  };
});

serviceCatalogContract("catalog-file in memory", async () => ({
  port: createFileCatalog({ name: "memory-example", path: null }),
  async readOnly() {
    return {
      port: createFileCatalog({
        name: "ro",
        path: null,
        readOnly: true,
        seed: [
          {
            name: "kept",
            displayName: null,
            purpose: "Kept.",
            placement: null,
            docs: [],
            backup: null,
            notes: "",
          },
        ],
      }),
      existing: "kept",
    };
  },
  cleanup: async () => undefined,
}));
