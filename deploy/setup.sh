#!/bin/bash
# Turns a new Linode with Ubuntu 24.04 into a game server that runs in containers. Run once, as root:
#   bash setup.sh play.example.com
# Running it again is safe: it leaves settings that are there alone, and puts a changed compose.yaml or Caddyfile in
# place (it takes effect at the next low-range-deploy). See README.md beside this file.
set -euo pipefail
domain=${1:-}
[[ $domain =~ ^[a-z0-9.-]+\.[a-z]{2,}$ ]] || { echo "Give the domain players will open, for example: bash setup.sh play.example.com" >&2; exit 1; }
[ "$(id -u)" = 0 ] || { echo "Run this as root." >&2; exit 1; }
version=${VERSION:-master}       # before the next line, which sets a VERSION of its own: Ubuntu's
. /etc/os-release
[ "$ID" = ubuntu ] || echo "This was written for Ubuntu 24.04. On $PRETTY_NAME parts of it may not work." >&2
here=$(cd "$(dirname "$0")" && pwd)
dir=/opt/low-range
image=${IMAGE:-ghcr.io/kkeo/low-range}

export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y curl gnupg ufw unattended-upgrades ca-certificates gzip

# Docker and its Compose plugin, from Docker's own package source, so that they get security updates with everything else.
install -d -m 755 /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg | gpg --dearmor --yes -o /etc/apt/keyrings/docker.gpg
chmod a+r /etc/apt/keyrings/docker.gpg
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu $VERSION_CODENAME stable" > /etc/apt/sources.list.d/docker.list
apt-get update
apt-get install -y docker-ce docker-ce-cli containerd.io docker-compose-plugin
# Logs of the containers are kept small, the containers keep running while Docker itself is updated, and IPv6 visitors
# reach the proxy with their own address (ip6tables, with enable_ipv6 in compose.yaml).
[ -f /etc/docker/daemon.json ] || { printf '{\n  "log-driver": "local",\n  "live-restore": true,\n  "ip6tables": true\n}\n' > /etc/docker/daemon.json; systemctl restart docker; }
systemctl enable --now docker

install -d -m 755 "$dir" "$dir/caddy"
install -m 644 "$here/compose.yaml" "$dir/compose.yaml"
install -m 644 "$here/caddy/Caddyfile" "$dir/caddy/Caddyfile"
[ -f "$dir/.env" ] || printf 'DOMAIN=%s\nIMAGE=%s\nBACKUP_DIR=/var/backups/low-range\n' "$domain" "$image" > "$dir/.env"
[ -f "$dir/server.env" ] || sed "s/play\.example\.com/$domain/g" "$here/low-range.env.example" > "$dir/server.env"
chmod 600 "$dir/server.env"
# The server runs as the user node of the image (1000), which writes the backups.
install -d -m 700 -o 1000 -g 1000 /var/backups/low-range

install -m 755 "$here/deploy.sh" /usr/local/bin/low-range-deploy
install -m 755 "$here/backup.sh" /usr/local/bin/low-range-backup
install -m 755 "$here/admin.sh" /usr/local/bin/low-range-admin
install -m 755 "$here/status.sh" /usr/local/bin/low-range-status
install -m 644 "$here/low-range-backup.service" "$here/low-range-backup.timer" /etc/systemd/system/

# A token to read the image, when its package on GitHub is not public (deploy/README.md).
if [ -n "${GHCR_TOKEN:-}" ]; then
	echo "$GHCR_TOKEN" | docker login ghcr.io -u "${GHCR_USER:-kKEo}" --password-stdin
fi

# Docker opens the ports it publishes (80 and 443) by itself; the firewall keeps everything else out.
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable
systemctl daemon-reload
systemctl enable --now low-range-backup.timer

low-range-deploy "$version"
echo
echo "Done. Open https://$domain/ once the domain points to this machine."
echo "Next: fill in OPERATOR and CONTACT in $dir/server.env, and ADMIN_TOKEN for the dashboard, then run low-range-deploy."
