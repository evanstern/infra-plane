#!/bin/sh
# ip-agent.sh: the infra-plane guest agent (spec 187 D3). It runs inside the microVM and answers
# one request per vsock connection. `serve` listens on vsock port 5000 through socat and starts
# `handle` for each connection; `handle` reads one request on stdin and writes the reply on stdout
# (so it can be tested with a pipe in place of vsock).
#
# The protocol is line based and every value is base64 (one line, no wrapping):
#   EXEC <timeoutSec> <cwd-b64|-> <argc>   then argc lines (an argument each), then
#   ENV <n> then n lines `NAME=<value-b64>`, then STDIN <b64>
#     reply: EXIT <code> <timedOut 0|1>, STDOUT <b64>, STDERR <b64>   (each stream cut at 64 KiB+1)
#   PUT <path-b64> <octal mode> <b64>   reply: OK | ERR <msg-b64>
#   GET <path-b64>                      reply: FILE <b64> (cut at 1 MiB+1) | ERR <msg-b64>
#   PING                                reply: READY
# File paths must lie inside /work. Test hooks: IP_AGENT_ROOT prefixes every path it touches and
# IP_AGENT_TMP is where scratch files go (default /tmp); neither is set in a real guest.
set -u

WORK=/work
ROOT=${IP_AGENT_ROOT:-}
TMPBASE=${IP_AGENT_TMP:-/tmp}
STREAM_CAP=65536
FILE_CAP=1048576
T=

# dec <b64>: the exact bytes (trailing newlines kept) in $DEC.
dec() {
  DEC=$(printf '%s' "$1" | base64 -d 2>/dev/null; printf x)
  DEC=${DEC%x}
}

enc() { base64 | tr -d '\n'; }

reply_err() { printf 'ERR %s\n' "$(printf '%s' "$1" | enc)"; }

safe_path() {
  case $1 in
    "$WORK"/*) ;;
    *) return 1 ;;
  esac
  case "$1/" in
    */../* | */./* | *//*) return 1 ;;
  esac
  return 0
}

cmd_put() {
  dec "$1"
  p=$DEC
  safe_path "$p" || { reply_err "path outside $WORK"; return 0; }
  case $2 in
    '' | *[!0-7]*) reply_err "bad mode"; return 0 ;;
  esac
  f=$ROOT$p
  mkdir -p "${f%/*}" 2>/dev/null || { reply_err "cannot make the folder"; return 0; }
  printf '%s' "$3" | base64 -d >"$f" 2>/dev/null || { reply_err "cannot write the file"; return 0; }
  chmod "$2" "$f" 2>/dev/null || { reply_err "cannot set the mode"; return 0; }
  printf 'OK\n'
}

cmd_get() {
  dec "$1"
  p=$DEC
  safe_path "$p" || { reply_err "path outside $WORK"; return 0; }
  f=$ROOT$p
  [ -f "$f" ] || { reply_err "not found"; return 0; }
  printf 'FILE %s\n' "$(head -c $((FILE_CAP + 1)) "$f" | enc)"
}

cmd_exec() {
  sec=$1
  cwdb=$2
  argc=$3
  case $sec in '' | *[!0-9]*) reply_err "bad timeout"; return 0 ;; esac
  case $argc in '' | *[!0-9]*) reply_err "bad argc"; return 0 ;; esac
  [ "$sec" -ge 1 ] && [ "$argc" -ge 1 ] || { reply_err "bad request"; return 0; }
  set --
  i=0
  while [ "$i" -lt "$argc" ]; do
    IFS= read -r line || { reply_err "short request"; return 0; }
    dec "$line"
    set -- "$@" "$DEC"
    i=$((i + 1))
  done
  read -r head n || { reply_err "short request"; return 0; }
  [ "$head" = ENV ] || { reply_err "expected ENV"; return 0; }
  case $n in '' | *[!0-9]*) reply_err "bad ENV count"; return 0 ;; esac
  ENVS=
  j=0
  while [ "$j" -lt "$n" ]; do
    IFS= read -r line || { reply_err "short request"; return 0; }
    ENVS="$ENVS$line
"
    j=$((j + 1))
  done
  read -r head sin || { reply_err "short request"; return 0; }
  [ "$head" = STDIN ] || { reply_err "expected STDIN"; return 0; }
  cwd=
  if [ "$cwdb" != "-" ]; then
    dec "$cwdb"
    if [ "$DEC" != "$WORK" ]; then
      safe_path "$DEC/x" || { reply_err "path outside $WORK"; return 0; }
    fi
    cwd=$ROOT$DEC
  fi
  T=$(mktemp -d "$TMPBASE/ipa.XXXXXX") || { reply_err "no scratch space"; return 0; }
  printf '%s' "$sin" | base64 -d >"$T/in" 2>/dev/null
  (
    if [ -n "$cwd" ]; then cd "$cwd" || exit 125; fi
    while IFS= read -r line; do
      [ -n "$line" ] || continue
      k=${line%%=*}
      v=${line#*=}
      case $k in '' | [0-9]* | *[!A-Za-z0-9_]*) exit 125 ;; esac
      dec "$v"
      export "$k=$DEC"
    done <<IP_ENV_END
$ENVS
IP_ENV_END
    exec timeout "$sec" "$@"
  ) <"$T/in" >"$T/out" 2>"$T/err"
  code=$?
  to=0
  [ "$code" -eq 124 ] && to=1
  printf 'EXIT %s %s\n' "$code" "$to"
  printf 'STDOUT %s\n' "$(head -c $((STREAM_CAP + 1)) "$T/out" | enc)"
  printf 'STDERR %s\n' "$(head -c $((STREAM_CAP + 1)) "$T/err" | enc)"
}

handle() {
  trap '[ -n "$T" ] && rm -rf "$T"' EXIT
  read -r cmd a b c || return 0
  case $cmd in
    PING) printf 'READY\n' ;;
    EXEC) cmd_exec "$a" "$b" "$c" ;;
    PUT) cmd_put "$a" "$b" "$c" ;;
    GET) cmd_get "$a" ;;
    *) reply_err "unknown command" ;;
  esac
}

case ${1:-} in
  serve) exec socat "VSOCK-LISTEN:${IP_AGENT_PORT:-5000},reuseaddr,fork" "EXEC:$0 handle" ;;
  handle) handle ;;
  *) echo "usage: ip-agent.sh serve|handle" >&2; exit 2 ;;
esac
