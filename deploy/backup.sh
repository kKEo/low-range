#!/bin/bash
# Copies the server's file to /var/backups/low-range and keeps two weeks of copies. With BACKUP_TO set in
# /etc/low-range/backup.env (an rclone address, such as linode:my-bucket/low-range) each copy also goes there.
# Installed as /usr/local/bin/low-range-backup.
set -euo pipefail
[ -f /etc/low-range/backup.env ] && . /etc/low-range/backup.env
slot=$(cat /etc/low-range/active)
dir=/var/backups/low-range
install -d -m 700 -o low-range -g low-range "$dir"
file="$dir/low-range-$(date -u +%Y%m%d-%H%M%S).db"
cd "/opt/low-range/$slot"
runuser -u low-range -- env DATA_DIR=/var/lib/low-range /usr/bin/node --no-warnings server/admin.mjs backup "$file"
gzip "$file"
find "$dir" -name 'low-range-*.db.gz' -mtime +14 -delete
if [ -n "${BACKUP_TO:-}" ]; then
	rclone copy "$file.gz" "$BACKUP_TO"
	rclone delete --min-age 14d --include 'low-range-*.db.gz' "$BACKUP_TO"
fi
