#!/bin/sh
# Stands in for an ssh command line in tests: the first argument is the host, the rest is the command.
echo "TRANSPORT host=$1"
shift
exec "$@"
