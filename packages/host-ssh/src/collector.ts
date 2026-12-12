// The collector: the one fixed, read-only script the adapter ever runs on a host (ADR-0029).
// It reads files and runs list commands, and prints sectioned text; it changes nothing. The
// script has no redirects, no network calls and no write command, and a test asserts that.
// Every hash and key body is handled on the host or in the adapter, never stored:
//  - the shadow file is reduced on the host to `name:set` or `name:none`;
//  - authorized_keys lines are prefixed `K ` so a file's content cannot forge a section header.
// `docs/host-hygiene.md` carries the same text between its collector markers; a test keeps the
// two equal. Whole script is one function called on the last line, so a command that reads
// standard input cannot eat the rest of a script piped to `sh -s`.

/** Bump when the output format changes; the parser refuses a different version. */
export const COLLECTOR_VERSION = 1;

/** Where the operator installs the script when the sudo rule is used. */
export const COLLECTOR_PATH = "/usr/local/libexec/infra-plane-hygiene";

export const COLLECTOR_SCRIPT = `#!/bin/sh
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
`;
