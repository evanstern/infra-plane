# Hypervisor host housekeeping: updates, disks and firewall

infra-plane reads the chores of a hypervisor host through its API (ADR-0093, spec 110, task
TASK-110): pending package updates, the health of each physical disk (SMART state and SSD wearout)
and whether the firewall is on. They appear as checks in the Health view and as a **Housekeeping**
panel on the node's Overview. The one write is a refresh of the package lists, and it is a plan an
operator approves. Installing updates, changing firewall rules and disk actions are out of scope;
host hygiene (spec 048) keeps covering hosts it reaches over SSH.

Without `IP_HOUSEKEEPING` the feature is absent: the route answers 404 and the panel and the plan
are not offered. Everything below uses placeholders; replace them in deployment configuration,
never in this repository. Do not point infra-plane at a real hypervisor until the operator has
said so. Development and tests use the fake (`IP_HOUSEKEEPING=fake`) and a fixture server only.

## What is read

| Read            | Proxmox API                                                                                                          | What infra-plane keeps                                                               |
| --------------- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Pending updates | `GET /nodes/{node}/apt/update`                                                                                       | name, installed and new version, security yes or no                                  |
| Disks           | `GET /nodes/{node}/disks/list`, and `GET /nodes/{node}/disks/smart` for a disk whose list entry has no SMART verdict | device, model, type, size, SMART state, percent of rated life used. No serial number |
| Firewall        | `GET /cluster/firewall/options`, `GET /nodes/{node}/firewall/options`                                                | the cluster switch and the node switch                                               |

A package counts as a security update when its `Origin` or `Section` names security. Proxmox
reports a disk's `wearout` as the percent of life **remaining**; infra-plane shows percent
**used** (`100 - wearout`). A disk with no indicator (a hard disk, or SMART off) shows "not
reported". One limit: a few SSDs expose only a "life used" attribute, which Proxmox passes
through unchanged, so such a disk reads as nearly worn out when new; raise
`IP_HOUSEKEEPING_WEAROUT_PCT` or ignore that disk's check. The finding is in
`specs/110-host-housekeeping/research.md`.

## The checks

Each node gets these checks, placed on `node:<name>`, and joined to the Health view (and so to
alert routing, spec 068):

| Check id                                       | State                                                                                                                                |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `housekeeping:<instance>/<node>/updates`       | up, with the count in the detail; degraded when a security update has been pending longer than `IP_HOUSEKEEPING_SECURITY_GRACE_DAYS` |
| `housekeeping:<instance>/<node>/disk/<device>` | down when SMART reports failed; degraded when wearout is at or above `IP_HOUSEKEEPING_WEAROUT_PCT`; else up                          |
| `housekeeping:<instance>/<node>/firewall`      | degraded when the cluster or the node firewall is off; else up                                                                       |

A part that cannot be read is **unknown** with its reason; it records no result, so the check goes
silent in time rather than reading as healthy. The health view has no separate "degraded" word: a
degraded or down housekeeping state is a failing check there, with the reason in its last result
("degraded: /dev/sdb has used 85% of its rated life"). The security grace is counted from when this
process first saw the update, so a restart starts it again.

## Refresh by plan

On the node's Overview, **Refresh update list** makes a plan of the action `node.updates.refresh`
(agents can plan it with `plan_change` and `params {node}`). The plan's preview says "the hypervisor
refreshes its package lists on `<node>`; nothing is installed". Only an operator approves it. The
fingerprint is a hash of the node's pending list, so a list that changed since the plan was made
refuses the apply and the plan is planned again. On apply the hypervisor runs its `apt update`
task; infra-plane follows it and reads the node again, and the next view shows the new count.

An agent reads the same facts with `get_host_housekeeping` (`node` optional).

## Configuration

| Variable                              | Default     | Meaning                                                                                                                                                                                                                                        |
| ------------------------------------- | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `IP_HOUSEKEEPING`                     | unset (off) | `proxmox` or `fake`. `proxmox` needs `IP_HYPERVISOR=proxmox` and reuses `IP_PVE_URL`, `IP_PVE_TOKEN_ID`, `IP_PVE_TOKEN_SECRET`, `IP_PVE_CA_FILE` and `IP_PVE_INSECURE_TLS`; no new credential. Start-up refuses it otherwise, naming this page |
| `IP_HOUSEKEEPING_WEAROUT_PCT`         | 80          | degraded at or above this percent of rated life used                                                                                                                                                                                           |
| `IP_HOUSEKEEPING_SECURITY_GRACE_DAYS` | 7           | days a security update may stay pending                                                                                                                                                                                                        |

### Token rights

The read token needs `Sys.Audit` on `/nodes` (it is what lists updates and disks) and, for the
firewall options, `Sys.Audit` on `/nodes/{node}` and `Sys.Audit` on `/` for the cluster option
(a missing cluster read leaves the cluster switch "unknown"). The refresh needs `Sys.Modify` on
`/nodes/{node}`; grant it only if you use the plan. Without it the plan fails at apply with a
permission error and nothing changes.

Example, in the Proxmox shell with placeholders (adjust the role and user to your own):

```text
pveum role add InfraPlaneHousekeeping --privs "Sys.Audit"
pveum aclmod /nodes --user infra-plane@pve --role InfraPlaneHousekeeping
# Only if you use "Refresh update list":
pveum aclmod /nodes/<node> --user infra-plane@pve --role PVESysAdmin
```

## Verify

1. Set `IP_HOUSEKEEPING=proxmox` next to the existing `IP_PVE_*` settings and restart.
2. Open the node's Overview: the Housekeeping panel lists the pending packages, the disks and the
   firewall within one health interval (60 seconds by default).
3. Compare a disk's "% used" with the SMART value the host's own screen shows (remember the
   conversion above).
4. The node's Health tab lists the three kinds of check. Nothing is written until you approve a
   refresh plan.
