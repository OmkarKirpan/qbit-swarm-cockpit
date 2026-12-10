#!/bin/sh
# Run Swarm Cockpit as PUID:PGID (linuxserver.io convention; Unraid uses 99:100).
set -e

# Started with `--user`/`user:` already: nothing to switch, just run.
if [ "$(id -u)" != "0" ]; then
  exec "$@"
fi

PUID="${PUID:-1000}"
PGID="${PGID:-1000}"
case "$PUID$PGID" in
  *[!0-9]*) echo "PUID and PGID must be numeric (got PUID=$PUID PGID=$PGID)" >&2; exit 1 ;;
esac
if [ "$PUID" = "0" ] || [ "$PGID" = "0" ]; then
  echo "Refusing to run as root: set PUID and PGID to a non-zero user and group." >&2
  exit 1
fi

DATA_DIR="${DATA_DIR:-/data}"
mkdir -p "$DATA_DIR"
# Only the state folder is ours to fix; downloads stay untouched (often mounted read-only).
if [ "$(stat -c '%u:%g' "$DATA_DIR")" != "$PUID:$PGID" ]; then
  chown -R "$PUID:$PGID" "$DATA_DIR"
fi

exec su-exec "$PUID:$PGID" "$@"
