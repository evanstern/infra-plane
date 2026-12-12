# VM console and resources

The VM page has a Resources tab (allocation, use over time, right-sizing hints, passed-through
devices, transcodes) and a Console action. Design record: `docs/adr/0034-vm-console-and-resource-capabilities.md`.

## Console

The console is an operator's live session on a running VM. The server signs in to the hypervisor
as a **console-only user**, opens the console and pipes it to the browser over a websocket at
`/api/console/<vmid>`. The browser never sees a credential, a ticket or the hypervisor's address.

- Operator only. An agent key is refused (any `Authorization` header), and the request's `Origin`
  must equal the origin of `IP_PUBLIC_URL`.
- One console per VM per operator. It closes after 15 minutes without traffic, when the VM stops,
  or when the operator closes it.
- `console.open` and `console.close` (with the duration) are written to the audit log. The
  screen and keystrokes are never recorded or logged.

### Why a separate user

Proxmox does not accept an API token on the console routes (`vncwebsocket`); a ticket from a
password login works. So the console uses its own user, not the token the rest of the system uses.

1. In Proxmox, create a user in the PVE realm (for example `console@pve`), with a long random
   password.
2. Give it the role that holds only `VM.Console` (and `VM.Audit` to read VM state), on the VMs
   that may have a console (path `/vms/<vmid>`, or `/pool/<pool>`). Nothing else.
3. Keep the password in Vaultwarden. Deploy it as a secret.
4. Set, on the server:

| Variable                                                      | Meaning                                                                   |
| ------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `IP_PVE_CONSOLE_USER`                                         | The console user, for example `console@pve`.                              |
| `IP_PVE_CONSOLE_PASSWORD` (or `IP_PVE_CONSOLE_PASSWORD_FILE`) | Its password. Read once at start-up; never logged, stored or sent onward. |

Both or neither. Without them there is no Console action for the Proxmox adapter. The existing
`IP_PVE_CA_FILE` applies to the console connection too.

### Live test caveat

The console flow is built against a fixture server written from the Proxmox documentation and
forum reports, not a live host (`specs/062-vm-console-resources/deviations.md`, D1). Before
production use, try it once against a real host with the operator's go-ahead: the websocket
subprotocol, the RFB version and security types, that the API token is refused on these routes,
and the TLS behaviour with your CA.

## Disk growth

"Grow disk" on a disk row (or on a disk-nearly-full hint) makes a `vm.disk.grow` plan: old size to
new size, with a note that the guest's filesystem is not grown. A smaller size is refused, and so
is a size above `IP_DISK_CEILING_GIB` when set. Applying it is a write to the hypervisor like any
other plan, and needs the operator's approval.

## Transcodes

`IP_MEDIA_FILE` is a JSON list of media servers. Each is placed on the VM it runs on (`vm:<vmid>`)
or on a stack that runs on it (`stack:<host>/<stack>`); its transcodes then show on that VM's
Resources tab, software ones marked "software (GPU not used)".

```json
[
  {
    "name": "media-example",
    "kind": "emby",
    "url": "http://media.example.internal:8096",
    "tokenEnv": "IP_MEDIA_EXAMPLE_KEY",
    "entity": "vm:101"
  }
]
```

The API key is read from the environment variable `tokenEnv` names; it never appears in the file.
Demo: `IP_MEDIA=fake` places a fake server on the demo's GPU VM.
