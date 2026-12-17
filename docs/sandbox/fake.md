# The fake sandbox adapter

`IP_SANDBOX=fake` keeps a sandbox in memory: a small filesystem and a table of scripted commands.
It is for the demo, the tests and trying the plan check without a host. It is refused when
`NODE_ENV=production`.

It knows a few commands by their first argument: a stand-in for `docker compose config` (fails when there is no compose file or a
service image is not a string), `terraform` (`init` and `validate`) and `true`. Any other
command exits 127. There are no other settings; the shared settings are in [README.md](README.md).

Nothing here touches a host or a network.
