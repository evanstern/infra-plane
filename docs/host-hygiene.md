# Host hygiene: the read-only account, the collector and the hosts file

infra-plane shows, for each VM or node it can log in to, which updates are pending (and how many
are security updates), whether a reboot is needed, which accounts can log in and which SSH keys
are authorized. It only reads. It has no operation that changes a host, and patching is a later,
separate card that goes through a gated plan. The decision is ADR-0029; the design is
`specs/048-host-hygiene/`.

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

| Key              | Required | Meaning                                                                                           |
| ---------------- | -------- | ------------------------------------------------------------------------------------------------- |
| `entity`         | yes      | The inventory entity the host is placed on: `vm:<vmid>` or `node:<name>`. Unique in the file.     |
| `address`        | yes      | Host name or address to connect to.                                                               |
| `port`           | no       | SSH port, 1 to 65535. Default `22`.                                                               |
| `user`           | yes      | The read-only account.                                                                            |
| `identityEnv`    | yes      | Name of the environment variable that holds the private key, or the path of a file that holds it. |
| `knownHostsPath` | yes      | Path of the known-hosts file (section 3).                                                         |
| `sudo`           | no       | `true` to run the installed collector under `sudo -n` (section 2). Default `false`.               |

The private key never appears in the file. An unset `identityEnv` variable stops start-up and names
the variable, never its value. Unknown keys in the file are errors. Unset `IP_HYGIENE_HOSTS_FILE`
and `IP_HYGIENE`: the feature is absent. A target whose entity is not in the inventory is ignored,
and the run summary names it.

`IP_HYGIENE=fake` configures the demo: fake facts on the fake hypervisor's VMs. It is refused with
`NODE_ENV=production`, and together with `IP_HYGIENE_HOSTS_FILE`.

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
Agents page only when hygiene is configured, and no schedule is created for you: add one, for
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
