# Research: VM console and resource views (spec 062)

## R1. Console with API tokens (the card's open question)

Proxmox forum threads report 401 on `vncwebsocket` / `termproxy` with API tokens, and a working
path with a ticket from a password login (`PVEAuthCookie`):

- https://forum.proxmox.com/threads/unable-to-connect-to-vncwebsocket-endpoint-via-api-token.113420
  (2022 to 2025: token fails, "does not look like a valid user name"; password + cookie works)
- https://forum.proxmox.com/threads/api-route-vncwebsocket-accessible-via-api-token.149199
  (2024: 401 with an Administrator token; no answer)

Conclusion: do not depend on the token. Q-A asks the operator; the build ships a console-only user.

Flow (Proxmox adapter): `POST /access/ticket` (username, password) → ticket + CSRF token;
`POST /nodes/{node}/qemu/{vmid}/vncproxy` with `websocket=1` (cookie + CSRF header) → `port`,
`ticket`; open `wss://<host>:8006/api2/json/nodes/{node}/qemu/{vmid}/vncwebsocket?port=…&
vncticket=…` with the cookie; the server pipes frames between it and the browser's socket. TLS
with the configured CA file, as the adapter already does. Must be verified live before production.

## R2. Metrics and allocation (Proxmox)

`GET /nodes/{node}/qemu/{vmid}/config` → `cores`, `sockets`, `memory`, `balloon`, disks
(`scsiN`, `virtioN`, `sataN`, `ideN` strings with `size=`), `hostpciN`. `GET …/rrddata?
timeframe=hour|day|week&cf=AVERAGE` → points with `cpu` (0-1), `mem`, `maxmem`, `diskread`,
`diskwrite`, `netin`, `netout` (bytes/s). Resize: `PUT …/resize` `disk=scsi0&size=48G`
(absolute) → task id. GPU devices: `hostpciN` value `0000:01:00,pcie=1,x-vga=1`; name from
`GET /nodes/{node}/hardware/pci` when allowed, else the address.

## R3. Right-sizing rules

Over 7 days of `week` rrddata (30-min points): CPU p95 as % of all vCPUs; if p95 < 25% and cores ≥
4 → propose `ceil(p95 × cores / 0.6)` (min 1). Memory p95 of `mem/maxmem`: > 90% → propose +50%
rounded up to 1 GiB; < 30% and ≥ 4 GiB → propose half. Disk: use TASK-43's forecast/state when the
VM disk has one, else hypervisor disk size vs. the metrics source's disk %. Need ≥ 3 days of points.

## R4. Websocket in the server

The API runs on Hono over Node. Use `@hono/node-ws` (or the `ws` package) for the upgrade on
`/api/console/:vmid`; check the session cookie and the `Origin` against `IP_PUBLIC_URL`; operator
role only. Browser side: `@novnc/novnc` (RFB client) in a client-only component. Both are new
dependencies: add them with `env -u npm_config_manage_package_manager_versions pnpm add` and pick
versions older than pnpm's minimumReleaseAge window (the policy rejects anything newer); record
the versions in deviations.

## R5. Media-server port (Q-B)

```ts
interface Transcode { client: string; item: string | null; videoCodec: string | null;
  hardware: boolean | null; at: Date }
interface MediaServerPort { readonly name: string; readonly kind: string;
  listTranscodes(deadline: Date): Promise<Transcode[]> }
```

Emby: `GET /Sessions` with header `X-Emby-Token: <api key>` → sessions with `TranscodingInfo`
(`VideoCodec`, `IsVideoDirect`, `HardwareAccelerationType` or `TranscodeReasons`). hardware =
`HardwareAccelerationType` present and not "none". Field names verified only against fixtures.

## R6. Fake

hypervisor-fake gains resources, a week of synthetic metrics per demo VM (one over-allocated, one
memory-starved), resize, and a console that serves a minimal RFB greeting over a local websocket
so the client connects in tests and the demo; media-server-fake with two transcodes.
