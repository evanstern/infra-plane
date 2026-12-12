# Quickstart: VM console and resources (demo, fake hypervisor)

1. Open a demo VM's Resources tab: allocation, four charts (hour, day, week), and hints (one demo
   VM is over-allocated on CPU, another starved of memory).
2. The demo media VM shows its passed-through GPU and two transcodes, one in software.
3. Press Console, confirm: the console view connects to the fake console; the audit log shows
   `console.open`; close it: `console.close` with a duration.
4. On a disk row press Grow disk, enter a larger size: a plan shows old → new size and the guest
   filesystem note; approve: the disk reads the new size; a smaller size is refused.
5. Sign in as an agent key: no console operation is listed.
