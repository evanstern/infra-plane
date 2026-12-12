// Demo catalog for the fake runtime's stacks (`createDemoRuntimes`): three services (the proxy declares it routes to the shop), one whose stack
// holds an unpinned image and one that expects no backup.
import type { CatalogEntryInput } from "@infra-plane/core";

export const demoCatalogEntries = (): CatalogEntryInput[] => [
  {
    name: "shop",
    displayName: "The shop",
    purpose: "Sells things to customers: web front end, background worker and cache.",
    placement: { stack: "docker-example-01/shop" },
    docs: [{ title: "Shop runbook", ref: "https://docs.example.internal/shop/runbook" }],
    backup: { expected: "subject", subject: "service:shop" },
    notes: "",
    dependsOn: [],
  },
  {
    name: "proxy",
    displayName: "Edge proxy",
    purpose: "Terminates TLS and routes requests to the other services.",
    placement: { stack: "docker-example-01/proxy" },
    docs: [],
    backup: { expected: "none", reason: "Stateless; rebuilt from its Compose file." },
    notes: "",
    dependsOn: [{ service: "shop", label: "routes to" }],
  },
  {
    name: "dns",
    displayName: "Local DNS",
    purpose: "Answers names for the local network.",
    placement: { stack: "docker-example-01/dns" },
    docs: [],
    backup: { expected: "none", reason: "Stateless; rebuilt from its Compose file." },
    notes: "",
    dependsOn: [],
  },
  {
    name: "scratch",
    displayName: "Scratch tool",
    purpose: "A throwaway tool run by hand; its image is not pinned.",
    placement: { stack: "docker-example-01/ungrouped" },
    docs: [],
    backup: null,
    notes: "",
    dependsOn: [],
  },
];
