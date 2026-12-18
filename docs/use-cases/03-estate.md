# C. Estate

Knowing what exists, where it runs, what it leans on and whether it is covered.

## UC-C01 Survey the estate

Actors: Owner
Goal: "Show me everything I run, and where it is weak."
Scenes:

- **S1 Estate page (main).** Owner opens `/estate`: nodes and VMs, catalogued services, links to the
  reports. The coverage matrix shows each service against Monitored, Backed up, Restore-tested,
  Documented (and the other columns); gaps are visible at a glance.
- **S2 Open a cell.** Owner chooses a gap in the matrix and lands where it is fixed (for example
  the service's Backups tab).
- **S3 Empty catalogue.** With no service catalogued the page says so and offers "Add a service".

Grounding: `docs/help/estate.md`, `docs/service-catalog.md`; e2e `coverage.spec.ts`.

## UC-C02 Understand one node

Actors: Owner; Hypervisor
Goal: "Is this host healthy and tidy?"
Scenes:

- **S1 Node page (main).** Owner opens `/estate/nodes/node-a`: brief with state and use; Overview
  with its VMs and the Housekeeping panel (pending package updates, disk SMART and SSD wear, firewall).
- **S2 Tabs.** Health (checks, CPU, memory, disk), Resources, Changes, Logs; a tab with nothing to
  show is absent.
- **S3 Refresh the package lists.** Owner chooses the refresh; it is a plan; after apply the counts
  update (UC-D01 rules apply).
- **S4 Worn disk flagged.** The SSD at 85% wear shows as a check that needs attention, with a dot
  on Health.

Grounding: `docs/host-housekeeping.md`; e2e `host-housekeeping.spec.ts`, `node-resources.spec.ts`.

## UC-C03 Understand one VM

Actors: Owner; Hypervisor
Goal: "What is this VM, what runs on it, is it healthy and backed up?"
Scenes:

- **S1 Brief and Overview (main).** Owner opens `/estate/vms/9001`: name and state, where it runs,
  CPU/memory/disk bars; "Details" opens VMID, node, uptime, lock. Overview lists "What runs here"
  (stacks, containers running in words, top flag) and one Disk line with growth.
- **S2 Needs you.** A VM with open Inbox items shows "Needs you" under the head, one link each;
  absent when none.
- **S3 Tabs and More.** Overview, Backups, Snapshots, Changes, Health; More holds Resources, Logs,
  Docs ("More: Logs" when on it). A dot marks a tab that needs attention. Each tab has its own
  address.
- **S4 Resources and right-sizing.** Resources shows allocation vs use over time, hints (9002
  over-allocated CPU, 9003 starved of memory), passed-through devices (9003 GPU) and transcodes.
- **S5 Stopped VM.** 9004 shows stopped: Actions offers "Start" only; Console says it needs a
  running VM.
- **S6 Docs tab.** The documents that describe the VM, cited by source.
- **S7 Nothing runs here.** A VM with no known stacks says "Nothing is known to run on this VM."

Grounding: `docs/help/vm-page.md`, `docs/console.md`; e2e `vm-resources.spec.ts`, `entity-more.ts`.

## UC-C04 Use a VM's console

Actors: Owner; Hypervisor
Goal: "Get a screen and keyboard on the VM."
Scenes:

- **S1 Open and close (main).** Owner chooses "Console", confirms; the console shows the VM's
  screen; "Close console" ends it. Audit records open and close.
- **S2 Viewer cannot.** A viewer has no Console control.

Grounding: `docs/console.md`, ADR-0034; e2e `vm-resources.spec.ts`.

## UC-C05 Understand one stack

Actors: Owner; Runtime relay
Goal: "Are this stack's containers up, and does it match what is declared?"
Scenes:

- **S1 Brief and containers (main).** Owner opens `/estate/stacks/docker-example-01/shop`: brief
  with containers up; Overview lists each container as one line; a line opens in place to image,
  restarts, volumes and "Restart"/"Stop" (each makes a plan).
- **S2 Storage and networks.** One line "n volumes, m networks"; it opens to the two lists.
- **S3 Needs you.** Open items and known image updates for the stack, each linking to where it is
  acted on.
- **S4 Drift dot.** A drifted stack shows a dot on Changes; Changes shows "Declared vs running" and
  the config diff.
- **S5 Reconcile switch.** One line says Reconcile is on or off; opening it shows the switch and
  what it does (UC-D09).
- **S6 More: Dependencies, Secrets.** Dependencies shows what the stack leans on and what leans on
  it; Secrets shows names, sources, ages (R4).
- **S7 Logs.** Logs tab filtered to the stack (UC-E07).

Grounding: `docs/help/stack-page.md`, `docs/runtime-relay.md`; e2e `runtime.spec.ts`, `drift.spec.ts`.

## UC-C06 Catalogue a service

Actors: Owner
Goal: "Name this thing the way I think of it."
Scenes:

- **S1 Add (main).** Owner opens `/estate/services/new` from "Add a service", fills the form,
  "Save". The service page opens and the coverage matrix has its row.
- **S2 Invalid form (failure).** A missing name or a bad placement is refused with the field
  marked; nothing is saved.
- **S3 Read a service page.** `/estate/services/shop`: Overview with status note, Backups, Health,
  Changes, Dependencies, Secrets, Routes, DNS records, Logs, Docs, as they apply.
- **S4 Docs disagree with live state.** The Docs tab shows "Disagrees with live state" where a
  document says something the live read contradicts.

Grounding: `docs/help/add-a-service.md`, `docs/service-catalog.md`; e2e `coverage.spec.ts`.

## UC-C07 Write a status note for the household

Actors: Owner; Household member (reads it)
Goal: "Tell the family why the shop is slow."
Scenes:

- **S1 Set a note (main).** On the service Overview, Owner writes a status note (one line, at most
  280 characters) with an optional end time and saves. The household page shows it on that service.
- **S2 Clear it.** Owner clears it; the household page no longer shows it.
- **S3 Note expires.** After the end time, the household no longer sees it; the service page still
  shows it, marked expired, so it can be renewed.
- **S4 Too long (failure).** 281 characters or a line break is refused.
- **S5 By asking.** Owner asks the assistant to set the note; it asks first, then sets it.

Grounding: `docs/household-status.md`; e2e `household-status.spec.ts`.

## UC-C08 See what breaks if something goes away

Actors: Owner
Goal: "What depends on this?"
Scenes:

- **S1 Dependency map (main).** Owner opens `/estate/map` from "Dependency map"; picks an entity;
  sees what it runs on and what leans on it.
- **S2 Documents mode.** Owner chooses "Documents"; the documents about the entity appear as
  edges; "Open in map" from any entity page lands here with it picked.
- **S3 Blast radius on a plan.** A plan's "What it touches" names what the change takes with it.

Grounding: `docs/dependencies.md`, `docs/knowledge-graph.md`; e2e `dependencies.spec.ts`,
`knowledge-graph.spec.ts`.

## UC-C09 Look after shared storage

Actors: Owner; NAS; client hosts
Goal: "Will a share fill, and does every mount still answer?"
Scenes:

- **S1 Shares list (main).** `/estate/shares` lists instances and shares with use and forecast.
- **S2 One share.** `/estate/shares/<instance>/<share>`: Overview with capacity and "Fills around
  <date>", Health (mounts), Dependencies, Changes.
- **S3 Stale mount, remount.** A client mount stops answering; the share's Health shows it; Owner
  plans a remount; after apply the probe answers again.
- **S4 Remount fails (failure).** The remount outcome is a failure; the plan's outcome says so and
  the item stays.
- **S5 Re-scan.** Owner asks for a re-scan of the NAS; capacities update with a new read time.

Grounding: `docs/storage.md`; e2e `storage.spec.ts`.

## UC-C10 Deal with an unknown device

Actors: Owner; Discovery sources; Source of truth (NetBox)
Goal: "What is this thing on my network?"
Scenes:

- **S1 Devices list (main).** `/estate/devices` lists unknown devices with address, how they were
  seen, open ports.
- **S2 Adopt.** Owner opens one, chooses "Adopt", gives a name, purpose, optional host: a
  `device.adopt` plan; after apply the device is known and catalogued.
- **S3 Ignore.** Owner chooses "Ignore" with a reason: a `device.ignore` plan; the device leaves
  the list.
- **S4 Ignored device returns.** Its open ports change; it comes back as unknown.
- **S5 NetBox knows it.** A device listed in NetBox never shows as unknown.
- **S6 Source fails (failure).** A discovery source cannot be read; the page says which and when it
  last answered.

Grounding: `docs/discovery.md`, `docs/source-of-truth.md`; e2e `network-discovery.spec.ts`.

## UC-C11 Check a context engine

Actors: Owner; Knowledge sources
Goal: "Is my knowledge where the assistant can reach it?"
Scenes:

- **S1 Engines list (main).** `/estate/engines` lists Akashic, wikis, MCP sources and the others,
  each with state and document count.
- **S2 One engine.** Overview (corpus), Retrieval (how questions are answered from it, recent
  citations), Health, Changes.
- **S3 Engine down (failure).** An unreachable engine shows as such, and answers say the source was
  not reachable rather than inventing.

Grounding: `docs/mcp-sources.md`, context engines design; e2e `engines.spec.ts`, `mcp-sources.spec.ts`.

## UC-C12 Provision a new VM

Actors: Owner; IaC runner; Forge; Hypervisor
Goal: "Make me a new VM the same way as the others."
Scenes:

- **S1 Propose (main).** Owner chooses "New VM" in the Estate tree; `/provision` shows the form for
  a profile (`demo-vm`); Owner fills it; infra-plane renders the file and shows what the IaC tool
  would do; a draft pull request opens on the forge.
- **S2 Merge, then plan.** The pull request merges on the forge; the proposal page
  (`/estate/vms/proposals/<id>`) shows the saved plan at the merge revision; Owner approves and
  applies; the VM appears in the estate.
- **S3 Invalid input (failure).** A bad name or size is refused by the form; no pull request opens.
- **S4 Pull request closed unmerged.** The proposal shows it ended; nothing is planned.

Grounding: `docs/provisioning.md`, spec 076; e2e `provisioning.spec.ts`.
