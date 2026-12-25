#!/bin/bash
# The operator's tool (server/admin.mjs), run in the active slot on the server's own file. Installed as
# /usr/local/bin/low-range-admin. A file it writes (file <track>) lands in the backup folder, BACKUP_DIR in .env.
set -euo pipefail
dir=${LOW_RANGE_DIR:-/opt/low-range}
slot=$(cat "$dir/active" 2>/dev/null) || { echo "No version is on the air yet. Run low-range-deploy first." >&2; exit 1; }
tty=; [ -t 0 ] && [ -t 1 ] && tty=-t
exec "${ENGINE:-docker}" exec -i $tty -w /backups "low-range-$slot" node --no-warnings /app/server/admin.mjs "$@"
