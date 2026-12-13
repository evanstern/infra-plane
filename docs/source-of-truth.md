# A source of truth for the network (NetBox)

If you keep your devices and addresses in NetBox, infra-plane can read them so that a device NetBox
lists never shows up as an unknown device. The sync is **read-only and one way**: infra-plane never
writes to NetBox. The design is `specs/129-network-discovery/` and
`docs/adr/0120-network-discovery-and-source-of-truth.md`; discovery itself is `docs/discovery.md`.

What it does: every `intervalMinutes` (default 15), and on **Import now** in Settings, infra-plane
reads NetBox's devices, virtual machines, IP addresses, interfaces and prefixes. A discovered MAC or
address that matches an entry is known; the NetBox name is shown for that device. The last import
and any error word are shown in Settings, Discovery and source of truth. A failed import keeps the
last good inventory.

## Configure

In the `IP_DISCOVERY_FILE` (see `docs/discovery.md`):

```json
{
  "sourceOfTruth": {
    "kind": "netbox",
    "url": "https://netbox.example.internal",
    "tokenEnv": "NETBOX_TOKEN",
    "caFile": "/etc/ip/netbox-ca.pem",
    "intervalMinutes": 15
  }
}
```

`tokenEnv` names the environment variable that holds the API token; start-up refuses when it is not
set and never prints it. `caFile` or `insecureTls: true` are for an https NetBox with its own
certificate.

## The token

Create a **read-only** API token (NetBox: your profile, API Tokens, untick "Write enabled"). The user
behind it needs view permission on `dcim.device`, `dcim.interface`, `virtualization.virtualmachine`,
`ipam.ipaddress` and `ipam.prefix`. Nothing else; infra-plane sends only GET requests. NetBox refuses
a token without those rights, and the Settings section then shows the word `Forbidden`.

## Verify

Settings, Discovery and source of truth, **Import now**. The line shows the time, the number of
devices, addresses and prefixes read, and no error. Then a device NetBox lists, seen on the network,
does not appear as Unknown device found in the Inbox.
