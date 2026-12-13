---

name: boot-order
title: Boot order after a power cut
description: The order to start the lab in after a power cut; read when the lab is down and must be brought back.
kind: concept
page: null
related: [maintenance-window]
---

# Boot order after a power cut

Start the lab from the bottom up:

1. Storage first. Wait until the shares are mounted and healthy.
2. The hypervisor node next. Wait for its web page to answer.
3. The infrastructure VMs: DNS, then the proxy.
4. Everything else, in any order.

Check the backups report once the lab is up. See [[maintenance-window]] before changing anything
else the same day.
