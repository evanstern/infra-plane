import { dnsRecordsContract } from "@infra-plane/core/test/contract";
import { createFakeDns } from "../src/index.js";

dnsRecordsContract("dns-fake", async () => {
  const seed = {
    unmanaged: { name: "printer.example.internal", type: "A", value: "192.0.2.77" },
    managed: { name: "shop.example.internal", type: "A", value: "192.0.2.30" },
  } as const;
  return {
    port: createFakeDns({
      id: "lan-example",
      records: [seed.unmanaged, seed.managed],
      managed: ["shop.example.internal A"],
    }),
    expected: { id: "lan-example", adapter: "fake" },
    seed,
    async cleanup() {},
  };
});
