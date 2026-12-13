# Research: spec 110 (TASK-110)

## R1. Wearout semantics (Proxmox `Diskmanage.pm`)

Source read 2026-12-12: `src/PVE/Diskmanage.pm` in `github.com/proxmox/pve-storage` (master).

- `GET /nodes/{node}/disks/list` returns `wearout` per disk: a number, or the string `"N/A"` when the
  host has no indicator (spinning disks, SMART off, a failed SMART read). `health` is the SMART
  overall text (`PASSED`, `OK`, `FAILED!`, `SMART Disabled`) or `UNKNOWN` when the read failed.
- `wearout` is percent **remaining**, not used:
  - NVMe and SAS text output: `Percentage Used: N%` is stored as `100 - N` (decimals allowed).
  - ATA SSDs: the normalised SMART `value` of the first of these registers the disk has, in this
    order: `Media_Wearout_Indicator`, `SSD_Life_Left`, `Wear_Leveling_Count`,
    `Perc_Write/Erase_Ct_BC`, `Perc_Rated_Life_Remain`, `Remaining_Lifetime_Perc`,
    `Percent_Lifetime_Remain`, `Lifetime_Left`, `PCT_Life_Remaining`, `Lifetime_Remaining`,
    `Percent_Life_Remaining`, `Percent_Lifetime_Used`, `Perc_Rated_Life_Used`. Normalised values
    count down from 100, so the first eleven are "remaining".
- Caveat: the last two registers (`Percent_Lifetime_Used`, `Perc_Rated_Life_Used`) are "used"
  figures that Proxmox passes through unchanged, and the API does not say which register was read.
  A drive that exposes only one of those would read as nearly worn out when new. The adapter does not
  guess; the docs name the limit, and the operator can lift `IP_HOUSEKEEPING_WEAROUT_PCT`.
- Conversion in the adapter: `wearoutPct (used) = 100 - wearout`, clamped to 0..100; `"N/A"` or a
  non-number is `null`.
- `GET /nodes/{node}/disks/smart?disk=<devpath>` returns `health`, `type` (`ata` or `text`),
  `attributes` and `text`. The adapter asks it only when the list says `UNKNOWN`.

## R2. Other reads

- `GET /nodes/{node}/apt/update` rows: `Package`, `OldVersion` (absent for a new dependency),
  `Version`, `Origin`, `Section`, `Title`. Security: `Origin` or `Section` matches `/security/i`.
- `POST /nodes/{node}/apt/update` refreshes the package lists and returns a task id (UPID); it
  needs `Sys.Modify` on `/nodes/{node}`.
- `GET /cluster/firewall/options` and `GET /nodes/{node}/firewall/options`: `enable` is `0` or `1`.
  The datacenter option defaults to off when absent; the node option defaults to on.
- A node name Proxmox does not know answers 500 "hostname lookup ... failed"; the adapter maps it to
  NotFound.
