# Quickstart (demo, fakes)

1. Start the demo with `IP_NETWORK=fake` and the catalog fake. Open the proxy service page: the
   Routes tab shows one changed, one missing and one extra route. Open the DNS service page: one
   missing record and one unmanaged record.
2. Press Plan sync on Routes: the plan page shows the per-file diff and the blast radius.
3. Approve and apply as the operator: the Routes tab shows every route in sync; a Timeline event
   `network.synced` appears.
4. Do the same for DNS records: the unmanaged record is untouched.
