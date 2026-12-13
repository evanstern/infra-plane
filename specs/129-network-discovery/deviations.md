# Deviations from the spec and plan (spec 129)

Where the spec or plan left a detail open, the simplest option consistent with existing patterns
was taken. Each is recorded here.

1. **Adopt placement defaults to the entry's own name.** When `placementHost` is blank, the catalog
   entry is placed on `{ host: <entry name> }`, and the plan says so. A discovered device is not a VM
   or a stack, and a catalog entry needs a placement.
2. **One plan target kind for all three actions.** `network.scan`, `device.adopt` and `device.ignore`
   share the target `{ kind: "discovery", subject: "scan" | "device", key, name, vmid: null }` and one
   fingerprint `{ discoveryHash, subject, targetCounter }`. A new preview kind `network-scan` carries
   the subnet, probes and expected traffic.
3. **One package holds both fakes.** `packages/discovery-fake` holds the fake discovery source, the
   fake source of truth, the demo data and the control port. The plan listed them separately; they
   share the demo's addresses and one control server.
4. **Pi-hole session code is duplicated, not extracted.** `packages/discovery-pihole` repeats the small
   session logic (`POST /api/auth`, `X-FTL-SID`, close after each read) rather than extracting a shared
   client from `dns-pihole`, so this task does not touch a shipped adapter.
5. **The runtime passive adapter wraps an optional method no adapter implements yet.** The workload
   runtime port gains optional `addresses?()`; `createRuntimeDiscovery` uses it where present. No
   runtime adapter implements it, so the `runtime` instance sees nothing until one does. `docs/discovery.md`
   says so.
6. **NetBox also reads `/api/ipam/prefixes/`.** The spec names devices, virtual machines, IP addresses and
   interfaces; prefixes are read too, to show the count in Settings. Still read-only (GET only).
7. **The adopt catalog write is signed by the planning operator.** The writer is `plan.requestedBy` when
   that is an operator, else a synthetic operator actor (`subject: "discovery"`), because the catalog
   port refuses a non-operator writer and an agent can propose the plan.
8. **Device records carry a `removed` flag.** The record store has no delete, and `put` is insert-only,
   so a forgotten device is marked `removed` through `compareAndSet`. Two record types were added:
   `discovered-device` (needs `conditionalWrite`) and `network-scan`.
9. **Last observe and import status is held in memory.** Each instance's last read time and error word,
   and the source of truth's last import, are kept by the service and reset on restart; scans and
   devices are stored. The first interval after a restart refills them.
10. **Demo control port 9511** (`IP_DISCOVERY_CONTROL_PORT`), the next free after 9510 (9509 is the
    Paperclip fixture, 9510 provisioning; nothing above was used). Published on loopback in
    `deploy/compose.demo.yaml`.
11. **Timeline `device.*` events carry no entity.** `device.found`, `device.adopted`, `device.ignored`
    and `network.scanned` are system facts with a null entity, because a device is not yet an entity
    kind the timeline filters by. `ENTITY_KEY_RE` accepts `device:<key>` so a later slice can add it.
12. **Known-join sources for host access and DNS are closures built in server wiring.** `KnownSource`
    reads host-access addresses and the A records of the DNS instances (all A records, not only those
    of catalog hosts), so a host or name the estate already holds never raises an item. A resolved
    name of a catalog host is covered by the second.
13. **A device page, not a device tab set.** The device entity has the Overview only; its history is the
    Timeline. A list page `/estate/devices` backs the Unadopted group's link and the breadcrumb.
14. **API failure word for "not configured" is `unsupported`.** The write routes answer 409
    `unsupported` rather than a new `discovery.not_configured` code, to avoid widening the gate's code
    union for a message.
15. **Authorization of the import and observe routes.** They are POSTs, so ADR-0100 checks them as a
    `change` on the estate, while the audit entry is kind `read` (they only read other systems).
