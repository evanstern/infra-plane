# Engine API fixture server

`engine-fixture-server.ts` is a small in-memory HTTP server that answers the Docker Engine API
endpoints the adapter is allowed to call (research R2), as a read-limited relay would. It lets the
runtime contract suite run without a real Docker host.

- Response shapes follow the Engine API (`/containers/json`, `/containers/{id}/json`,
  `/containers/{id}/logs`, `/volumes`, `/networks`, `/version`, `/_ping`), as recorded from a
  development engine and reduced to the fields the adapter reads.
- No real host data is included. Host and image names (`docker-example-01`,
  `registry.example.internal`), container ids and the bearer token are invented.
- The server listens on `127.0.0.1` on an ephemeral port. It records every request, so tests can
  assert the adapter calls nothing outside the allow-list. Anything else answers 403, like the relay.
- Logs are multiplexed (8-byte frame headers) for normal containers and raw for TTY containers.
  `follow=1` holds the connection open until the client disconnects; `emitLine` pushes a line.
- Simulated rules: stop and restart change the container's state and counters; stop on an already
  stopped container answers 304; an unknown id answers 404; `forbid` makes a route answer 403.
