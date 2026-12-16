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
    id: "runbook-snapshot-vm",
    title: "Runbook: snapshot a VM",
    locator: "runbooks/snapshot-vm.md",
    url: "https://example.internal/docs/runbooks/snapshot-vm",
    // An executable runbook (spec 118). Its hit words are the fence word only, so questions in
    // the other walks never retrieve it; the Runbooks list finds it by searching for that word.
    content: `# Runbook: snapshot a VM

Take a snapshot of a VM before a change, after reading its state. Run it from the VM's Docs tab.

\`\`\`infra-plane-params
entity:
  description: The VM to snapshot, as vm:<id>
snapshot:
  description: Name of the snapshot to take
  default: runbook-snapshot
\`\`\`

## 1. Read the VM

\`\`\`infra-plane tool=get_vm title="Read the VM"
vmid: "{{vmid}}"
\`\`\`

## 2. See the snapshots it already has

\`\`\`infra-plane tool=list_snapshots title="List snapshots"
vmid: "{{vmid}}"
\`\`\`

## 3. Take the snapshot

This proposes a plan. Approve it on its plan page; the run waits for the result.

\`\`\`infra-plane tool=plan_change title="Take the snapshot"
action: snapshot.create
vmid: "{{vmid}}"
params:
  name: "{{snapshot}}"
\`\`\`

## 4. Check the host

This runs a shell command on the VM as its runbook account. Even a read like this is a plan: the
page shows the host, the account and the exact text, and nothing runs until the plan is approved.
(The demo's fake host has a runbook account on this VM and answers with a fixed line.)

\`\`\`infra-plane-sh host={{entity}} title="Check uptime" timeout=30
uptime
\`\`\`

## 5. A step that cannot run

\`\`\`infra-plane tool=not_a_tool title="Unknown tool"
a: 1
\`\`\`
`,
    hitWords: ["infra", "plane"],
  },
  {
    id: "runbook-check-disk",
    title: "Runbook: check a VM's disk and uptime",
    locator: "runbooks/check-disk.md",
    url: "https://example.internal/docs/runbooks/check-disk",
    // An executable runbook with two host commands (spec 154): the start offers to approve both at
    // once. Its hit words are the fence word only, like the snapshot runbook's.
    content: `# Runbook: check a VM's disk and uptime

Look at a VM's disk use and how long it has been up. Both steps run a shell command on the VM as its
runbook account; the run can approve both at once, after showing them.

\`\`\`infra-plane-params
entity:
  description: The VM to check, as vm:<id>
\`\`\`

## 1. Disk use

\`\`\`infra-plane-sh host={{entity}} title="Check disk use" timeout=30
df -h
\`\`\`

## 2. Uptime

\`\`\`infra-plane-sh host={{entity}} title="Check uptime" timeout=30
uptime
\`\`\`
`,
    hitWords: ["infra", "plane"],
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
  {
    id: "ci-runner",
    title: "Build runner notes",
    locator: "docs/ci-runner.md",
    url: "https://example.internal/docs/ci-runner",
    content: "The build runner demo-ci runs the nightly image builds and is rebuilt every month.",
    hitWords: ["ci", "runner"],
  },
  // The knowledge graph's demo documents (spec 132). Both are found by a search for vm:9001, whose
  // only word in common with anything else is its number. The first lists its entities in front
  // matter (a declared link); the second only mentions the VM (a guess, drawn dashed).
  {
    id: "vm-9001-notes",
    title: "demo-web operations notes",
    locator: "docs/demo-web-notes.md",
    url: "https://example.internal/docs/demo-web-notes",
    content:
      "---\nentities: [vm:9001, service:shop]\n---\n# demo-web operations notes\n\nVM 9001 serves the shop front end. Restart it after a database failover.",
    hitWords: ["9001"],
  },
  {
    id: "rack-notes",
    title: "Rack and cabling notes",
    locator: "docs/rack-notes.md",
    url: "https://example.internal/docs/rack-notes",
    content:
      "The rack holds the hosts of node-a. Cable labels follow the VM numbers, for example 9001.",
    hitWords: ["9001"],
  },
  // Nine notes that share only common words with a question such as "what do the notes say about
  // <name>": they outrank the one note that names the entity, which is what the entity-aware
  // search (spec 091) exists to fix. Ids sort after the other documents.
  ...Array.from(
    { length: 9 },
    (_, i): FakeItemSeed => ({
      id: `planning-note-${i + 1}`,
      title: `Planning meeting note ${i + 1}`,
      locator: `docs/planning/${i + 1}.md`,
      url: `https://example.internal/docs/planning/${i + 1}`,
      content: `The planning notes of week ${i + 1} say the team is doing a review of the onboarding checklist.`,
      hitWords: ["notes", "say", "doing", "about"],
    }),
  ),
];
