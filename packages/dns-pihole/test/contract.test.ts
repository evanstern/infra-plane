import { randomBytes } from "node:crypto";
import { dnsRecordsContract } from "@infra-plane/core/test/contract";
import { createPiholeDns } from "../src/index.js";
import { startFakePihole } from "./fake-pihole.js";

dnsRecordsContract("dns-pihole (fake v6 server)", async () => {
  const pw = `pw-${randomBytes(6).toString("hex")}`;
  const server = await startFakePihole(pw);
  server.hosts.push("192.0.2.77 printer.example.internal", "192.0.2.30 shop.example.internal");
  const seed = {
    unmanaged: { name: "printer.example.internal", type: "A", value: "192.0.2.77" },
    managed: { name: "shop.example.internal", type: "A", value: "192.0.2.30" },
  } as const;
  return {
    port: createPiholeDns({
      id: "lan-example",
      url: server.url,
      passwordEnv: "PIHOLE_TEST_PW",
      env: { PIHOLE_TEST_PW: pw },
      managed: () => ["shop.example.internal A"],
    }),
    expected: { id: "lan-example", adapter: "pihole" },
    seed,
    cleanup: () => server.close(),
  };
});
