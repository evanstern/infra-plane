---

name: estate
title: Estate
description: The Estate page and tree: finding a VM, node, stack or service, adding a service, the reports and the context engines.
kind: page
page: /estate
related: [vm-page, stack-page, add-a-service, backups-report, timeline]
---

# Estate

The Estate page lists your nodes and VMs, the services you catalogue, and links to the reports. The
tree on the left ("Estate") lists the same things and stays open while you move between pages.

## Find a VM, node, stack or service

Choose it in the Estate tree, or open the [[command-bar]] with Ctrl or Cmd+K and type its name.
Each one has a page with tabs. The tabs a page shows depend on what exists for it. A VM's page is
described in [[vm-page]].

## Add a service

Under "Services" choose "Add a service". See [[add-a-service]].

## Create a new VM

Choose "New VM" in the Estate tree. This opens the provision form. The form proposes a VM; nothing
is created until you approve the proposal, as with any plan ([[plans-and-approval]]).

## See the dependency map

Choose "Dependency map" on the Estate page.

## Open a report

The Estate reports are Storage, Expiry, Backups, Health, Drift, Hygiene and Logs. Each is a page
under the Estate section. The Backups report is described in [[backups-report]].

Every report has the same shape: one sentence with the count that matters, a line saying when the
sources were read (open it to see each source; a source that cannot be reached shows as an alert
above the sentence), and two tabs, "Needs you" and "All". The report opens on "Needs you". When
nothing needs you it opens on "All" and "Needs you" says "Nothing needs you." A row says what is
wrong in words and opens the subject's own page.

- **Health.** "2 of 5 checks are up. 4 need you." "Needs you" holds the checks that are down, going
  up and down or silent, and the findings about the checks themselves (a check that never runs,
  disk pressure, logs that are not capped). A row opens the Health tab of the VM, node, stack or
  service the check is about. "All" lists every check, then the hosts' CPU, memory and disk.
- **Storage.** "1 of 4 stores have room. 3 need you." "Needs you" holds the stores that are full,
  the ones that will fill (with the date, such as "Fills around 2026-12-21") and the ones read from
  a storage instance that cannot be reached. A row is a share, volume or VM disk, shown by an icon,
  with its use. A share opens its page and a VM disk opens its VM.
- **Drift.** "3 of 4 stacks match what is declared. 1 needs you." "Needs you" holds the stacks whose
  declaration, host files or running containers differ, and those whose config check found changes
  or failed. A row says what differs in words, for example "web: declared image 1.4, running
  image 1.5", and opens the stack's Changes tab, which has the findings and the config diff.
  "All" lists every stack, then the Infrastructure workspaces and when the last check ran.
- **Hygiene.** "3 of 5 hosts are tidy. 2 need you." "Needs you" holds the hosts with security
  updates waiting, a reboot needed, or no good collection (the row says why, for example "Not
  collected: the host could not be reached"). Plain updates are on the row under "All" but do not
  need you. A row opens the host's Health tab. "All" lists every host, then the SSH keys across
  hosts and the hosts that hold each one.
- **Expiry.** "1 of 5 items are not due soon. 4 need you." "Needs you" holds the certificates,
  domains and VPN keys inside their notice window or already expired, and the tunnels that are
  down. A row says when it ends in words, such as "Expires in 5 days, on 2026-12-17" or "Expired 2
  days ago". A certificate that a renewal entry covers has a "Renew" button beside its row; it
  plans the renewal, and nothing runs until you approve the plan. "All" lists every item and tunnel.

## Context engines

The context engines (the systems the assistant reads your knowledge from) are listed under Estate.
Open one to see Overview, Retrieval, Health and Changes tabs.
