# Quickstart: spec 055

Demo stack (`deploy/compose.demo.yaml`, fake hypervisor, runtime and catalog):

1. Plan a reboot of VM 9001: the plan page lists the blast radius (host, stacks, workloads, services).
2. Open a stack whose volume is shared: its Dependencies tab lists the other stack with the volume.
3. Edit a demo service, add "Depends on" another service with label "reads", save: both tabs show it.
4. Open `/estate/map`, select VM 9001: its blast radius is highlighted with the same count.
5. Ask "What breaks if VM 9001 goes away?": the answer lists the same entities.
