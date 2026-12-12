import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { proxyRoutesContract } from "@infra-plane/core/test/contract";
import { createLocalTransport, createTraefikFileProxy } from "../src/index.js";

proxyRoutesContract("proxy-traefik-file (local transport)", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ip-traefik-"));
  const port = createTraefikFileProxy({
    id: "edge-example",
    transport: createLocalTransport({ dir, prefix: "ip-" }),
  });
  return {
    port,
    expected: { id: "edge-example", adapter: "traefik-file" },
    async plantForeign() {
      // The operator's own file, and a prefixed file without the header.
      await writeFile(join(dir, "static.yml"), "http: {}\n");
      await writeFile(join(dir, "ip-handmade.yml"), "http: {}\n");
      return async () =>
        (await readFile(join(dir, "static.yml"), "utf8")) === "http: {}\n" &&
        (await readFile(join(dir, "ip-handmade.yml"), "utf8")) === "http: {}\n";
    },
    async cleanup() {
      await rm(dir, { recursive: true, force: true });
    },
  };
});
