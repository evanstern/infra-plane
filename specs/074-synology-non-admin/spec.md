# Feature Specification: Synology adapter for a non-admin account

**Feature branch:** `claude/project-thread-jm8wq5` · **Card:** TASK-128 · **Spec:** 074
**Status:** Final. Amends spec 060 (R2, deviation D1). ADR-0032 stands.

## Context

Spec 060 built the adapter from recalled field names. The first read of a real appliance
(DSM 7.1.1, an account outside the administrators group) showed:

| Call | Answer |
| --- | --- |
| `SYNO.API.Auth` `login` with `session: "infra-plane"` | Error 402 (permission denied) |
| The same login without `session` | Success, with a `sid` |
| `SYNO.Storage.CGI.Storage` `load_info` | Error 105 |
| `SYNO.Core.Share` `list` | Error 105 |
| `SYNO.FileStation.List` `list_share`, version 2, `additional: ["volume_status","real_path"]` | Success |

A File Station share has this shape:

```json
{
  "isdir": true,
  "name": "media",
  "path": "/media",
  "additional": {
    "real_path": "/volume1/media",
    "volume_status": { "freespace": 15051829727232, "readonly": false, "totalspace": 57570068791296 }
  }
}
```

The list also holds the account's own home: `name` is `home` and `real_path` is
`/volume1/homes/<account>`. The list holds only the shares that the account may read.

## Design decisions

- **D1. No session name.** Login and logout send no `session` parameter. `format: "sid"` stays.
- **D2. Admin calls first.** The adapter tries the admin calls. Error 105 on either of them switches
  the adapter to File Station for both lists, and it stays there until it logs in again. So a
  refused call is not repeated at every poll.
- **D3. Only 105 switches.** Any other error keeps its present mapping.
- **D4. Volumes from shares.** In File Station mode a volume is derived from each share whose
  `real_path` starts with `/volume<n>/`. Its id is `volume_<n>`, the id the admin call gives, so the
  capacity history continues if the account changes. Its name is `Volume <n>`. Total is
  `totalspace`. Use is `totalspace - freespace`, never below 0. Status is `unknown`: File Station
  does not say whether a volume is degraded. A missing or malformed number is null.
- **D5. Shares.** A share is kept when `real_path` is exactly `/volume<n>/<name>`. This drops the
  account's home. `usedBytes` and `quotaBytes` are null. A share on another path (a USB disk) is
  kept with a null `volumeId` when `real_path` is exactly `/<mount>/<name>`.
- **D6. Capabilities tell the truth.** In File Station mode `quotas` is false.
- **D7. Refused there too.** When File Station also refuses, the error is `Forbidden` and its message
  names the instance and the DSM code. When it answers with no share, the error is `Forbidden` with
  a message that the account can read no shared folder. An empty list must not look healthy.
- **D8. Still read-only.** `SYNO.FileStation.List` `list_share` is the only new call.

## Success criteria

- **SC1** Against a fixture that refuses a login with a session name (402), the adapter signs in.
- **SC2** Against a fixture in non-admin mode, both lists answer per D4 and D5, and each admin call
  is made at most once per login.
- **SC3** Against a fixture in admin mode, every present mapping test passes unchanged.
- **SC4** The storage service reads a File Station instance: shares appear, the volume gets capacity
  samples, and no inbox item or check reports the `unknown` status as a fault.
- **SC5** No password or session id is in a URL, a message or a log.
