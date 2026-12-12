// The patch script: the one fixed script the patch adapter ever runs on a host (ADR-0042). It is
// installed by the operator, root-owned, at PATCH_PATH, and the patch account may run exactly that
// file under `sudo -n`. It takes one argument, `all` or `security`; anything else prints a refusal and
// touches nothing. `docs/host-hygiene.md` carries the same text between its patch-script markers; a
// test keeps the two equal.
//
// What it runs:
//  - apt hosts: `apt-get update`, then for `all` an `apt-get upgrade --with-new-pkgs` (new
//    dependencies are installed, nothing is removed), and for `security` an
//    `apt-get install --only-upgrade` of exactly the upgradable packages whose origin is a security
//    pocket (the same rule the collector uses to count security updates, so the plan's pending set
//    and the patch agree). No unattended-upgrades package is needed.
//  - dnf hosts: `dnf -y upgrade`, with `--security` for security.
// Both run non-interactively, keep a changed configuration file as the host has it, never reboot,
// and never remove a package on purpose. The changed packages are found by comparing the package
// database before and after, so the result does not depend on the package manager's wording.
//
// Output is a versioned list of `@@` headers and two sections whose lines are prefixed (`P ` for a
// changed package, `L ` for the package manager's own output), so a line of output cannot forge a
// header. The whole script is one function called on the last line, so a command that reads standard
// input cannot eat the rest of a script piped to `sh -s`.

/** Bump when the output format changes; the parser refuses a different version. */
export const PATCH_VERSION = 1;

/** Where the operator installs the script; the only path the sudo rule allows. */
export const PATCH_PATH = "/usr/local/libexec/infra-plane-patch";

export const PATCH_SCRIPT = `#!/bin/sh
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
    dpkg-query -W -f '\${Package} \${Version}\\n' | sort > "$tmp/before"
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
    dpkg-query -W -f '\${Package} \${Version}\\n' | sort > "$tmp/after"
    if [ -e /var/run/reboot-required ]; then
      reboot=yes
    fi
  elif [ -x /usr/bin/dnf ]; then
    echo "@@pm dnf"
    rpm -qa --qf '%{NAME} %{VERSION}-%{RELEASE}\\n' | sort > "$tmp/before"
    if [ "$scope" = security ]; then
      dnf -y upgrade --security > "$tmp/log" 2>&1
    else
      dnf -y upgrade > "$tmp/log" 2>&1
    fi
    rc=$?
    rpm -qa --qf '%{NAME} %{VERSION}-%{RELEASE}\\n' | sort > "$tmp/after"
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
`;
