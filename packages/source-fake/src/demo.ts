import type { FakeItemSeed } from "./fake.js";

/** Name of the demo document source. The demo helper and the walk address it by this name. */
export const DEMO_SOURCE_NAME = "docs";

/**
 * The scripted demo corpus: placeholder names only. Hit words are explicit, so a question about
 * something else (the walk asks about a coffee machine) finds nothing and the answer abstains.
 * The wording is written to match the scripted demo model in `@infra-plane/llm-fake`.
 */
export const DEMO_CORPUS: readonly FakeItemSeed[] = [
  {
    id: "runbook",
    title: "Backup runbook",
    locator: "runbooks/demo-web.md",
    url: "https://example.internal/docs/runbooks/demo-web",
    content:
      "The backup runbook is kept at runbooks/demo-web.md. Backups of demo-web and demo-db run nightly at 02:00. Restores take ten minutes per VM. Review this runbook every quarter.",
    hitWords: [
      "backup",
      "backups",
      "runbook",
      "runbooks",
      "restore",
      "restores",
      "current",
      "quarter",
      "nightly",
    ],
  },
  {
    id: "restart",
    title: "Restart a VM",
    locator: "runbooks/restart.md",
    url: "https://example.internal/docs/runbooks/restart",
    content:
      "To restart demo-web, reboot it from the inventory page. Wait until the VM reports running again.",
    hitWords: ["restart", "reboot", "restarting", "rebooting"],
  },
  {
    id: "network",
    title: "Network layout",
    locator: "docs/network.md",
    url: "https://example.internal/docs/network",
    content: "Both nodes share one management network. Name resolution uses example.internal.",
    hitWords: ["network", "subnet", "dns", "management"],
  },
  {
    id: "adr-0002",
    title: "ADR 0002: Pin container images",
    locator: "docs/adr/0002-pin-images.md",
    url: "https://example.internal/docs/adr/0002-pin-images",
    content:
      "The image of demo-web is pinned to a fixed tag, so a restart never pulls a new build. Bump the tag only through a reviewed change.",
    hitWords: ["configured", "configuration", "configure", "adr"],
  },
  {
    id: "roster",
    title: "Node roster",
    locator: "docs/roster.md",
    url: "https://example.internal/docs/roster",
    content: "The roster places demo-web on node-b.",
    hitWords: ["roster"],
  },
];
