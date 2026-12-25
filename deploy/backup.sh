#!/bin/bash
# Copies the server's file to the backup folder (BACKUP_DIR in .env) and keeps two weeks of copies. With BACKUP_TO set
# in backup.env beside compose.yaml (an rclone address, such as linode:my-bucket/low-range) each copy also goes there.
# Installed as /usr/local/bin/low-range-backup, started every night by low-range-backup.timer.
set -euo pipefail
dir=${LOW_RANGE_DIR:-/opt/low-range}
engine=${ENGINE:-docker}
[ -f "$dir/backup.env" ] && . "$dir/backup.env"
slot=$(cat "$dir/active") || { echo "No version is on the air, so there is nothing to back up." >&2; exit 1; }
backups=$(sed -n 's/^BACKUP_DIR=//p' "$dir/.env" | tail -n 1); backups=${backups:-./backups}
case $backups in /*) ;; *) backups="$dir/${backups#./}" ;; esac
name="low-range-$(date -u +%Y%m%d-%H%M%S).db"
"$engine" exec "low-range-$slot" node --no-warnings /app/server/admin.mjs backup "/backups/$name"
gzip "$backups/$name"
find "$backups" -name 'low-range-*.db.gz' -mtime +14 -delete
if [ -n "${BACKUP_TO:-}" ]; then
	rclone copy "$backups/$name.gz" "$BACKUP_TO"
	rclone delete --min-age 14d --include 'low-range-*.db.gz' "$BACKUP_TO"
fi
