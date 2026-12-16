# Host hygiene: the read-only account, the collector and the hosts file

infra-plane shows, for each VM or node it can log in to, which updates are pending (and how many
are security updates), whether a reboot is needed, which accounts can log in and which SSH keys
are authorized. Collection only reads: the host-facts port has no operation that changes a host.
Patching is a separate, gated plan with its own account and its own fixed script (section 5). The
decisions are ADR-0029 (reading) and ADR-0042 (patching); the designs are `specs/048-host-hygiene/`
and `specs/063-vm-patching/`.

## A real host needs the operator's go-ahead

Do not point infra-plane at a real host until the operator has said so for that host.
Development and tests use the fake adapter (`IP_HYGIENE=fake`) and a local in-process SSH
server only. Everything below uses placeholders (`example.internal`, `192.0.2.x`); replace them in
deployment configuration, never in this repository.

## What is collected, and what never is

| Part            | Where it comes from                                               | Needs the sudo rule |
| --------------- | ----------------------------------------------------------------- | ------------------- |
| OS and version  | `/etc/os-release`                                                 | no                  |
| Pending updates | `apt list --upgradable` (apt) or `dnf check-update` (dnf)         | no                  |
| Reboot required | `/var/run/reboot-required` (apt), `dnf needs-restarting -r` (dnf) | no                  |
| Login accounts  | `/etc/passwd`: name, uid, shell                                   | no                  |
| Password is set | `/etc/shadow`, reduced on the host to `set` or `none`             | yes                 |
| Authorized keys | each login account's `~/.ssh/authorized_keys`                     | for other accounts' |

- Only `apt` (Debian, Ubuntu) and `dnf` (Fedora, RHEL family) are read. On anything else, updates
  and reboot read "not readable".
- The adapter reads the package manager's **cached** package lists. It never refreshes them,
  because that writes to the host. Keep the host's own timer (for example `apt-daily` or
  `dnf-makecache`) running, or the pending list can lag. If a dnf host has no cache the
  account may read, updates read "not readable".
- A password hash never leaves the host: the script prints `name:set` or `name:none`.
- A key body is read in memory by the adapter, turned into a fingerprint, and thrown away.
  Only the fingerprint, type, comment and holding accounts are kept.
- A part the account cannot read is reported as "not readable" with a reason; the rest still works.

## 1. Create the read-only account

On each host, as the operator:

```sh
# an account that nobody logs in to by password
useradd --create-home --shell /bin/sh --comment "infra-plane hygiene (read-only)" svc-hygiene
passwd --lock svc-hygiene
install -d -m 700 -o svc-hygiene -g svc-hygiene /home/svc-hygiene/.ssh
# paste the PUBLIC key; the private key lives in Vaultwarden and reaches infra-plane as a secret
echo "ssh-ed25519 AAAA...example hygiene@example.internal" > /home/svc-hygiene/.ssh/authorized_keys
chown svc-hygiene:svc-hygiene /home/svc-hygiene/.ssh/authorized_keys
chmod 600 /home/svc-hygiene/.ssh/authorized_keys
```

Give the account no group that grants more than it has by default (no `sudo`, `wheel` or `adm`
membership). Restrict the key to the collector if you like with `restrict` in `authorized_keys`;
it must still allow a command session.

Without anything else, the account reads everything in the table except the password flags and
other accounts' `authorized_keys`. That is a complete, working setup.

## 2. Optional: the sudo rule for the rest

To read password flags and every account's keys, install the collector at a fixed path and allow
the account to run exactly that file as root, with no arguments.

The adapter then runs `sudo -n /usr/local/libexec/infra-plane-hygiene` and nothing else. Without
the rule (`sudo: false` in the hosts file) it pipes the same script to `sh -s` and runs it
unprivileged. Both paths run identical text, so the unprivileged path is exactly what the sudo path
would do, minus root's access. This is the simplest secure choice: sudoers names one file, the file is root-owned
and not writable by the account, and the adapter has no way to run any other command as root. A
version number on the script's first output line makes the adapter refuse a stale copy
(`unsupported`), so upgrade the file when infra-plane tells you to.

The collector is the text below. A test keeps this block identical to the one the adapter
embeds, so copy it as it is:

<!-- collector:begin -->
```sh
#!/bin/sh
# infra-plane host hygiene collector, format 1. Read-only: it prints facts and changes nothing.
main() {
  echo "@@collector 1"
  echo "@@uid $(id -u)"
  echo "@@os"
  grep -E '^(ID|VERSION_ID|PRETTY_NAME)=' /etc/os-release
  if [ -x /usr/bin/apt-get ]; then
    echo "@@pm apt"
    echo "@@updates"
    apt list --upgradable
    echo "@@updates-rc $?"
    if [ -e /var/run/reboot-required ]; then
      echo "@@reboot yes"
      echo "@@reboot-pkgs"
      cat /var/run/reboot-required.pkgs
    else
      echo "@@reboot no"
    fi
  elif [ -x /usr/bin/dnf ]; then
    echo "@@pm dnf"
    echo "@@updates"
    dnf -C -q check-update
    echo "@@updates-rc $?"
    echo "@@updates-security"
    dnf -C -q check-update --security
    echo "@@updates-security-rc $?"
    echo "@@reboot-info"
    dnf -C -q needs-restarting -r
    echo "@@reboot-rc $?"
  else
    echo "@@pm none"
  fi
  echo "@@passwd"
  cat /etc/passwd
  if [ -r /etc/shadow ]; then
    echo "@@shadow ok"
    awk -F: '{ if ($2 == "" || $2 ~ /^[!*]/) print $1 ":none"; else print $1 ":set" }' /etc/shadow
  else
    echo "@@shadow unreadable"
  fi
  cut -d: -f1,6,7 /etc/passwd | while IFS=: read -r user home shell; do
    case "$shell" in
      */nologin | */false) continue ;;
    esac
    [ -d "$home" ] || continue
    if [ ! -x "$home" ]; then
      echo "@@keys-unreadable $user"
      continue
    fi
    keyfile="$home/.ssh/authorized_keys"
    if [ -r "$keyfile" ]; then
      echo "@@keys $user"
      sed 's/^/K /' "$keyfile"
    elif [ -e "$keyfile" ]; then
      echo "@@keys-unreadable $user"
    fi
  done
  echo "@@end"
}
main
```
<!-- collector:end -->

Install it, root-owned and not writable by anyone else:

```sh
install -d -m 755 -o root -g root /usr/local/libexec
install -m 755 -o root -g root infra-plane-hygiene /usr/local/libexec/infra-plane-hygiene
```

Then allow it, with `visudo -f /etc/sudoers.d/infra-plane-hygiene`:

```
svc-hygiene ALL=(root) NOPASSWD: /usr/local/libexec/infra-plane-hygiene ""
```

The empty `""` means the rule allows the file with no arguments only. Set `"sudo": true` for that
host in the hosts file.

## 3. The known-hosts file

The adapter checks every host's key strictly against a known-hosts file you give it, and never
adds to it. A host that has no entry, or whose key differs, is refused and shown as
`host-key-mismatch`; it is never accepted automatically. Build the file yourself and check each
fingerprint against the host (for example `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub` on the
host) before you trust it:

```
host-a.example.internal,192.0.2.10 ssh-ed25519 AAAA...example
[host-b.example.internal]:2222 ssh-ed25519 AAAA...example
```

A non-default port uses the bracketed form. Hashed entries (`|1|...`) work. Patterns, `@cert-authority`
and `@revoked` lines are ignored.

## 4. The hosts file

`IP_HYGIENE_HOSTS_FILE` points to a JSON array:

```json
[
  {
    "entity": "vm:9001",
    "address": "host-a.example.internal",
    "port": 22,
    "user": "svc-hygiene",
    "identityEnv": "IP_HYGIENE_KEY_HOST_A",
    "knownHostsPath": "/etc/infra-plane/hygiene-known-hosts",
    "sudo": true
  },
  {
    "entity": "node:pve-a",
    "address": "192.0.2.20",
    "user": "svc-hygiene",
    "identityEnv": "IP_HYGIENE_KEY_HOST_A",
    "knownHostsPath": "/etc/infra-plane/hygiene-known-hosts"
  }
]
```

| Key              | Required | Meaning                                                                                                                                     |
| ---------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `entity`         | yes      | The inventory entity the host is placed on: `vm:<vmid>` or `node:<name>`. Unique in the file.                                               |
| `address`        | yes      | Host name or address to connect to.                                                                                                         |
| `port`           | no       | SSH port, 1 to 65535. Default `22`.                                                                                                         |
| `user`           | yes      | The read-only account.                                                                                                                      |
| `identityEnv`    | yes      | Name of the environment variable that holds the private key, or the path of a file that holds it.                                           |
| `knownHostsPath` | yes      | Path of the known-hosts file (section 3).                                                                                                   |
| `sudo`           | no       | `true` to run the installed collector under `sudo -n` (section 2). Default `false`.                                                         |
| `patch`          | no       | `{"user", "identityEnv"}`: the patch account (section 5). Absent: the host cannot be patched.                                               |
| `runbook`        | no       | `{"user", "identityEnv"}`: the runbook account (section 6). Absent: runbook host commands cannot run on this host.                          |
| `drill`          | no       | `{"user", "identityEnv"}`: the archive-drill account (`docs/restore-drills.md`, "Archive drills"). Absent: the host cannot be a drill host. |

The private key never appears in the file. An unset `identityEnv` variable stops start-up and names
the variable, never its value. Unknown keys in the file are errors. Unset `IP_HYGIENE_HOSTS_FILE`
and `IP_HYGIENE`: the feature is absent. A target whose entity is not in the inventory is ignored,
and the run summary names it.

`IP_HYGIENE=fake` configures the demo: fake facts on the fake hypervisor's VMs. It is refused with
`NODE_ENV=production`, and together with `IP_HYGIENE_HOSTS_FILE`. `IP_HYGIENE=ssh` turns on SSH
with hosts set up only in the app ("Set up hosts in the app").

## 5. Patching

infra-plane can patch a **VM** through a gated plan, `host.patch`. Reading and writing are separate:
the read-only account of sections 1 to 4 stays read-only, and patching uses a second account and a
second key that exist only for this. The decision is ADR-0042.

How a patch goes:

1. The operator (or an agent, who can only propose) plans "security updates" or "all updates" for
   a VM. The plan collects fresh facts, lists the packages in scope with their versions, and is
   refused when none are pending, when the host has no `patch` entry, and for a node.
2. The operator approves the plan on its page. The gate puts a safety snapshot of the VM first
   (ADR-0041), then runs the patch script, then collects the host's facts again.
3. If the packages need a reboot, the plan's result says so and the plan page offers "Plan a
   reboot", a normal `vm.reboot` plan that the operator approves separately. A patch never reboots.
4. A new update that lands between plan and apply is drift: the apply is refused and the operator
   plans again. A package manager that fails partway fails the plan with its output; the safety
   snapshot stays for rollback, and nothing is retried.

There are no patch windows: a patch runs when the operator approves and applies it.

Nodes are not patched from infra-plane: a node has no hypervisor snapshot to protect it, so the
plan is refused. Patch a node by hand.

### The patch account

On each VM to patch, as the operator, create an account like the read-only one, with its own key:

```sh
useradd --create-home --shell /bin/sh --comment "infra-plane patch" svc-patch
passwd --lock svc-patch
install -d -m 700 -o svc-patch -g svc-patch /home/svc-patch/.ssh
# paste the PUBLIC key of the patch key pair; the private key lives in Vaultwarden
echo "ssh-ed25519 AAAA...example patch@example.internal" > /home/svc-patch/.ssh/authorized_keys
chown svc-patch:svc-patch /home/svc-patch/.ssh/authorized_keys
chmod 600 /home/svc-patch/.ssh/authorized_keys
```

Give the account no group that grants more than it has by default. The adapter logs in as this
account (with the key in the variable `patch.identityEnv` names), checks the host key strictly
against the same known-hosts file (section 3), and runs one command: `sudo -n
/usr/local/libexec/infra-plane-patch <all|security>`. It has no other code path to a command line,
and a test proves it.

### The script and the sudoers line

The script is the text below, installed root-owned at a fixed path. A test keeps this block
identical to the one the adapter embeds, so copy it as it is:

<!-- patch-script:begin -->
```sh
#!/bin/sh
# infra-plane patch script, format 1. One argument: all or security. It upgrades packages
# non-interactively, prints a parseable result, never reboots and never removes a package.
main() {
  scope="$1"
  echo "@@patch 1"
  if [ "$scope" != all ] && [ "$scope" != security ]; then
    echo "@@scope invalid"
    echo "@@rc 64"
    echo "@@end"
    return 0
  fi
  echo "@@scope $scope"
  tmp=$(mktemp -d) || { echo "@@rc 70"; echo "@@end"; return 0; }
  trap 'rm -rf "$tmp"' EXIT
  : > "$tmp/log"
  rc=0
  reboot=no
  if [ -x /usr/bin/apt-get ]; then
    echo "@@pm apt"
    export DEBIAN_FRONTEND=noninteractive
    dpkg-query -W -f '${Package} ${Version}\n' | sort > "$tmp/before"
    apt-get -y -q update > "$tmp/log" 2>&1
    rc=$?
    if [ "$rc" -eq 0 ] && [ "$scope" = all ]; then
      apt-get -y -q --with-new-pkgs -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold upgrade >> "$tmp/log" 2>&1
      rc=$?
    elif [ "$rc" -eq 0 ]; then
      apt list --upgradable 2> /dev/null | awk -F/ 'NF - 1 { split($2, o, " "); if (o[1] ~ /security/) print $1 }' > "$tmp/security"
      if [ -s "$tmp/security" ]; then
        xargs apt-get -y -q --only-upgrade -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold install < "$tmp/security" >> "$tmp/log" 2>&1
        rc=$?
      fi
    fi
    dpkg-query -W -f '${Package} ${Version}\n' | sort > "$tmp/after"
    if [ -e /var/run/reboot-required ]; then
      reboot=yes
    fi
  elif [ -x /usr/bin/dnf ]; then
    echo "@@pm dnf"
    rpm -qa --qf '%{NAME} %{VERSION}-%{RELEASE}\n' | sort > "$tmp/before"
    if [ "$scope" = security ]; then
      dnf -y upgrade --security > "$tmp/log" 2>&1
    else
      dnf -y upgrade > "$tmp/log" 2>&1
    fi
    rc=$?
    rpm -qa --qf '%{NAME} %{VERSION}-%{RELEASE}\n' | sort > "$tmp/after"
    dnf -C -q needs-restarting -r > /dev/null 2>&1
    if [ $? -eq 1 ]; then
      reboot=yes
    fi
  else
    echo "@@pm none"
    echo "@@rc 69"
    echo "@@end"
    return 0
  fi
  echo "@@rc $rc"
  echo "@@changed"
  awk 'NR == FNR { seen[$0] = 1; old[$1] = $2; next } !($0 in seen) { print "P " $1 " " (($1 in old) ? old[$1] : "-") " " $2 }' "$tmp/before" "$tmp/after"
  echo "@@log"
  tail -n 40 "$tmp/log" | sed 's/^/L /'
  echo "@@reboot $reboot"
  echo "@@end"
}
main "$@"
```
<!-- patch-script:end -->

Install it, root-owned and not writable by anyone else:

```sh
install -d -m 755 -o root -g root /usr/local/libexec
install -m 755 -o root -g root infra-plane-patch /usr/local/libexec/infra-plane-patch
```

Then allow the account to run it, with `visudo -f /etc/sudoers.d/infra-plane-patch`:

```
svc-patch ALL=(root) NOPASSWD: /usr/local/libexec/infra-plane-patch all, /usr/local/libexec/infra-plane-patch security
```

The two arguments are listed, so the rule allows exactly those two commands: no other argument
reaches the script. The script itself also refuses anything but `all` or `security`.

### What the script runs

Both package managers run non-interactively, keep a configuration file as the host has it when the
package ships a newer one, never reboot, and never remove a package on purpose. The changed packages
are found by comparing the package database before and after, so the result does not depend on the
package manager's wording.

| Host | `all`                                                    | `security`                                                                                                                   |
| ---- | -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| apt  | `apt-get update`, then `apt-get --with-new-pkgs upgrade` | `apt-get update`, then `apt-get --only-upgrade install` of exactly the upgradable packages whose origin is a security pocket |
| dnf  | `dnf -y upgrade`                                         | `dnf -y upgrade --security`                                                                                                  |

- On apt, "security" is chosen by the rule the collector uses to count security updates (the
  package's origin names a security pocket), so the plan's list and the patch agree. No
  `unattended-upgrades` package is needed. Installing a package may pull in new dependencies; it
  does not remove anything on purpose.
- On apt, `all` uses `--with-new-pkgs`, so a new kernel package that an upgrade depends on is
  installed. It is not `dist-upgrade`, so it never removes a package.
- Because the script refreshes the package lists (`apt-get update`), the plan's pending list is as
  fresh as the host's cache and the apply re-checks it: a different set is drift.
- On dnf, the reboot flag comes from `dnf needs-restarting -r`; on apt, from
  `/var/run/reboot-required`.

The script prints a versioned result: `@@patch 1`, the scope and package manager, `@@rc <exit
status>`, the changed packages (`P <name> <from> <to>`, `-` for a package that is new), the last 40
lines of the package manager's own output (each prefixed `L `, so a line of output cannot forge a
header), `@@reboot yes|no` and `@@end`. A different format number, or output with no `@@end`, is
`unsupported`. A package manager that exits non-zero is a **failed result**, not an error: the plan
shows the changed packages and the output.

### Patch configuration

A target in the hosts file gains an optional `patch` entry:

```json
{
  "entity": "vm:9001",
  "address": "host-a.example.internal",
  "user": "svc-hygiene",
  "identityEnv": "IP_HYGIENE_KEY_HOST_A",
  "knownHostsPath": "/etc/infra-plane/hygiene-known-hosts",
  "patch": { "user": "svc-patch", "identityEnv": "IP_PATCH_KEY_HOST_A" }
}
```

`patch.identityEnv` is named the way `identityEnv` is: the variable holds the key, or the path of a
file that holds it, and the key never appears in the file. A variable that is not set stops start-up
and names the variable. A target without `patch` cannot be patched; the UI says so and points here.
`IP_HYGIENE=fake` also gives fake patching: in the demo, `vm:9001` patches cleanly, `vm:9002` then
needs a reboot, `vm:9003`'s package manager fails, and `vm:9004` is unreachable.

A patch fails with one of the same five words as a collection (`unreachable`, `unauthorized`,
`host-key-mismatch`, `timeout`, `unsupported`). A refusal before the script ran (`unauthorized`,
`host-key-mismatch`, `unsupported`) fails the step. A lost connection or a timeout leaves it
unknown, because the host may be partly patched: check it before planning again. A host key
mismatch is never auto-accepted.

## 6. The runbook account

Runbook host command cells (`docs/runbooks.md`, "Host command cells"; ADR-0075) run as a separate
`runbook` account, never as the hygiene, patch or drill account. infra-plane gives it no sudo rule;
what it may do is what you grant that account on the host, so make it as unprivileged as the
runbooks you write allow.

```sh
# an account that nobody logs in to by password
sudo adduser --disabled-password --gecos "" ip-runbook
sudo install -d -m 700 -o ip-runbook -g ip-runbook /home/ip-runbook/.ssh
# paste the PUBLIC key of the runbook key pair; the private key lives in Vaultwarden
sudo tee /home/ip-runbook/.ssh/authorized_keys >/dev/null
sudo chown ip-runbook:ip-runbook /home/ip-runbook/.ssh/authorized_keys
sudo chmod 600 /home/ip-runbook/.ssh/authorized_keys
```

Name the account in the hosts file (`"runbook": {"user": "ip-runbook", "identityEnv": "IP_KEY_RUNBOOK"}`)
or in the app (Settings, Host access, Runbook user and key variable name). A user without a key
name, or the reverse, is refused. Then set `IP_RUNBOOK_COMMANDS=ssh`. Each command still needs an
approved plan.

## Set up hosts in the app

The hosts file (section 4) is the baseline for config-as-code. From spec 064 you can also set up,
change, disable and reset hosts in the app, under Settings, "Host access", or through the API
(`/api/host-access`) and the operations `host_access_list` (read, offered to agents),
`host_access_set`, `host_access_disable`, `host_access_enable` and `host_access_reset` (operator
only, audited, each with a preview and an undo). A change applies on the next collection or patch;
nothing restarts.

### Turn it on

- `IP_HYGIENE=ssh` turns on SSH collection and patching with hosts defined only in the app, and no
  file. Any deployment with `IP_HYGIENE_HOSTS_FILE` already has it on.
- `IP_HYGIENE=fake` is the demo: the section is shown read-only, and a write is refused with a
  message.

### How the app and the file layer

- A host in the file keeps the file's fields. An app record for the same entity overrides them one
  field at a time: address, port, the hygiene user, key name and sudo flag, the patch user and key
  name, the known-hosts lines, and the enabled flag. The view shows each field's source, `file` or
  `app`.
- An app record for an entity the file lacks adds a host. It must give an address, a hygiene user
  and key name, and the known-hosts lines.
- The app can disable a file host (collection and patching stop; enabling restores both) but cannot
  delete it. "Reset" drops the app's settings: a file host falls back to the file's entry, and an
  app-only host is removed.
- A field the file sets can be replaced in the app but not unset; to remove a file host's patch
  account, edit the file.

### Keys are named, never pasted

The app stores the **name** of the environment variable that holds each key, for example
`IP_KEY_HYGIENE`, never the key. Names are upper case letters, digits and underscores. The variable
holds the private key text, or the path of a file holding it, exactly as `identityEnv` does in the
file. The key itself stays in Vaultwarden and reaches infra-plane as a deployment secret
(`docs/deploy.md`). To use a new key:

1. Put the private key in the vault, and expose it to the infra-plane container as an environment
   variable with a new name (for example `IP_KEY_VM5`). Restart the deployment once for that.
2. Enter that name in the app. A name the deployment does not define shows the host as
   `key not available: IP_KEY_VM5`; patching that host is refused with the same words, and every
   other host keeps working.

For a hosts-file host, an unset variable still stops start-up and names the variable.

### Known-hosts lines

Paste the host's public key lines in OpenSSH `known_hosts` form, one per line, up to 20:

```
vm-5.example.internal ssh-ed25519 AAAA...example
[vm-5.example.internal]:2222 ssh-ed25519 AAAA...example
```

Any key type is accepted. `@cert-authority` and `@revoked` lines, comments and blank lines are
refused. Check each fingerprint against the host before you trust it, as in section 3. A host with
no lines and no file path is `host key unknown`, and its collection is refused as
`host-key-mismatch`. For a file host the adapter keeps reading the file's path unless the app holds
lines for it.

### Status words

| Status                     | Meaning                                                                    |
| -------------------------- | -------------------------------------------------------------------------- |
| `ok`                       | The host is enabled, its keys are set in the deployment, and it has a key. |
| `key-not-available:<NAME>` | The variable `<NAME>` (the hygiene or the patch key) is unset or empty.    |
| `host-key-unknown`         | No known-hosts lines and no known-hosts file path.                         |
| `disabled`                 | Switched off in the app; not collected and not patched.                    |

"Test connection" runs one read-only collection for the host, stores nothing, and shows the result
word (`ok` or one of the five words in "Why a collection failed") and the time.

### Step by step (for a person or an AI-guided setup)

Each step has a check, so a guide can stop and ask when one fails.

1. **Confirm the mode.** `GET /api/host-access` must answer `readOnly: false`. If it says
   `readOnly: true`, set `IP_HYGIENE=ssh` (or a hosts file) and restart once.
2. **Make the account.** On the host, create the read-only account (section 1), and optionally the
   sudo rule (section 2). For patching, create the patch account and install the patch script
   (section 5). Check: `ssh <account>@<host>` works with the new key from a trusted machine.
3. **Supply the keys.** Put each private key in the vault, expose it to infra-plane as an
   environment variable (see "Keys are named"), and restart once. Check: the variable name is in
   the deployment's configuration; do not read the value.
4. **Collect the host's public key.** Run `ssh-keyscan -t ed25519 <address>` from a trusted
   machine and verify the fingerprint on the host
   (`ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub`). Check: the two fingerprints match.
5. **Add the host.** In Settings, Host access, choose "Add host" and enter the entity
   (`vm:<vmid>` or `node:<name>`), address, port, the hygiene user and key name, the optional patch
   user and key name, and the known-hosts line from step 4. Check: the row appears with source
   badges `app` and a status of `ok`. `key not available` means step 3 is incomplete;
   `host key unknown` means step 4 is.
6. **Test it.** Press "Test connection". Check: the result is `ok`. A word means the cause in "Why
   a collection failed".
7. **Use it.** The next scheduled "Collect host hygiene" includes the host; the VM's Health tab
   offers patching when the patch account is set.

To stop using a host without losing its settings, disable it. To go back to the file's entry, or
to remove an app-only host, reset it; the operator is shown a preview first.

## Why a collection failed

Each failed host shows exactly one word:

| Word                | Meaning                                                                              |
| ------------------- | ------------------------------------------------------------------------------------ |
| `unreachable`       | No connection: refused, no route, name not found, or the connection dropped.         |
| `unauthorized`      | The host refused the account or key, or the sudo rule is missing or too narrow.      |
| `host-key-mismatch` | The host's key differs from the known-hosts file, or the file has no entry for it.   |
| `timeout`           | The collection did not finish before its deadline.                                   |
| `unsupported`       | The host answered, but not with collector output (no `sh`, a stale or missing copy). |

## Scheduling and reading

Collection runs as a scheduler job, "Collect host hygiene" (`hygiene.collect`). It is offered on the
Automation page only when hygiene is configured, and no schedule is created for you: add one, for
example every 6 hours. A run collects every target, at most 4 at a time, each with its own deadline
(two minutes, or the run's deadline when that is sooner). One host that fails is recorded with its
word above and the run still succeeds; the run fails only when every host fails.

Each run stores one `host-facts` record per host. The store has no delete, so a host owns 30 slots
and a run writes over its oldest one: the latest 30 collections per host are kept, and storage per
host never grows. A host shows "not collected" when its latest good facts are older than 3 days.

The facts are read through `GET /api/hygiene` (a row per host and the key table across hosts),
`GET /api/hygiene/:entity` (one host), and the agent operations `list_host_hygiene` and
`get_host_hygiene`. All are read only. Keys appear only by fingerprint, accounts only with a
password-set flag; no key body, password hash or private key is stored or served.
