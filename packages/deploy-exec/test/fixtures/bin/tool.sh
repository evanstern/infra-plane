#!/bin/sh
# A fake deploy tool for the exec-runner tests. It never touches a host: it prints what it was
# given and what FAKE_MODE tells it to, then exits. FAKE_MODE: ok (default), fail, hang, diff, spawn.
for a in "$@"; do
  echo "ARG[$a]"
done
echo "TOKEN is ${FAKE_TOKEN:-unset}"
case "${FAKE_MODE:-ok}" in
  fail)
    echo "TASK [start] ***"
    echo 'fatal: [docker-example-01]: FAILED! => {"msg": "boom"}'
    echo "problem on stderr" >&2
    exit 2
    ;;
  hang)
    echo "TASK [start] ***"
    sleep 30
    ;;
  *)
    echo "PLAY [deploy] ***"
    echo "TASK [pull images] ***"
    echo "changed: [docker-example-01]"
    echo "TASK [start services] ***"
    echo "ok: [docker-example-01]"
    echo "skipping: [docker-example-01]"
    ;;
esac
