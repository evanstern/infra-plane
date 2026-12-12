// The demo DNS server (spec 074 SC-001): against the demo declarations it shows one missing record
// (`wiki.example.internal`), one in sync (`shop.example.internal`) and one unmanaged record
// (`printer.example.internal`) that infra-plane lists and never touches.
import type { DnsRecord } from "@infra-plane/core";
import { createFakeDns, type FakeDns } from "./fake.js";

/** The records the demo declarations hold. */
export const DEMO_RECORDS: readonly DnsRecord[] = [
  { name: "shop.example.internal", type: "A", value: "192.0.2.30" },
  { name: "wiki.example.internal", type: "A", value: "192.0.2.30" },
];

export const createDemoDns = (id = "lan", managedNow?: () => readonly string[]): FakeDns =>
  createFakeDns({
    id,
    records: [
      { name: "shop.example.internal", type: "A", value: "192.0.2.30" },
      { name: "printer.example.internal", type: "A", value: "192.0.2.77" },
    ],
    managed: () => [...new Set(["shop.example.internal A", ...(managedNow?.() ?? [])])],
  });
