# Quickstart: provisioning (demo)

1. Start the demo with `IP_IAC=fake` (plus the demo hypervisor and forge fakes). Open a node page,
   press "New VM", pick the demo profile, fill name, cores, memory, template. Press "Preview": the
   file, the cloud-init preview and "1 to add" appear.
2. Press "Open draft PR", confirm the card. The Inbox shows the proposal with "Review pull request"
   and the fake PR link; the Timeline shows `vm.proposed`.
3. Merge the fake PR (the demo forge control, or the e2e helper). After the proposals read, the
   item's action is "Plan apply". Plan, approve, apply: the fake hypervisor lists the new VM and the
   proposal shows provisioned; the Timeline shows `iac.applied`.
4. Verify a real profile per `docs/provisioning.md`: preview only first; a real apply needs the
   operator's go-ahead.
