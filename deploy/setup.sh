#!/bin/bash
# Turns a new Linode with Ubuntu 24.04 into a game server. Run once, as root:   bash setup.sh play.example.com
# Running it again is safe: it leaves settings that are there alone. See README.md beside this file.
set -euo pipefail
domain=${1:-}
[[ $domain =~ ^[a-z0-9.-]+\.[a-z]{2,}$ ]] || { echo "Give the domain players will open, for example: bash setup.sh play.example.com" >&2; exit 1; }
[ "$(id -u)" = 0 ] || { echo "Run this as root." >&2; exit 1; }
. /etc/os-release
[ "$ID" = ubuntu ] || echo "This was written for Ubuntu 24.04. On $PRETTY_NAME parts of it may not work." >&2
here=$(cd "$(dirname "$0")" && pwd)
source=${REPO:-https://github.com/kKEo/low-range.git}

export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y curl gnupg git ufw unattended-upgrades ca-certificates

# Node.js 24 and Caddy, from their own package sources, so that they get security updates with everything else.
install -d -m 755 /etc/apt/keyrings
curl -fsSL https://deb.nodesource.com/gpgkey/nodesource.gpg.key | gpg --dearmor --yes -o /etc/apt/keyrings/nodesource.gpg
echo "deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_24.x nodistro main" > /etc/apt/sources.list.d/nodesource.list
curl -fsSL https://dl.cloudsmith.io/public/caddy/stable/gpg.key | gpg --dearmor --yes -o /etc/apt/keyrings/caddy.gpg
echo "deb [signed-by=/etc/apt/keyrings/caddy.gpg] https://dl.cloudsmith.io/public/caddy/stable/deb/debian any-version main" > /etc/apt/sources.list.d/caddy.list
chmod a+r /etc/apt/keyrings/*.gpg
apt-get update
apt-get install -y nodejs caddy

id low-range >/dev/null 2>&1 || useradd --system --home-dir /var/lib/low-range --shell /usr/sbin/nologin low-range
install -d -m 755 /opt/low-range /etc/low-range
[ -d /opt/low-range/repo ] || git clone --quiet --bare "$source" /opt/low-range/repo

[ -f /etc/low-range/server.env ] || { sed "s/play\.example\.com/$domain/g" "$here/low-range.env.example" > /etc/low-range/server.env; }
chmod 600 /etc/low-range/server.env
echo PORT=8401 > /etc/low-range/a.env
echo PORT=8402 > /etc/low-range/b.env
echo "DOMAIN=$domain" > /etc/low-range/caddy.env
install -d /etc/systemd/system/caddy.service.d
printf '[Service]\nEnvironmentFile=/etc/low-range/caddy.env\n' > /etc/systemd/system/caddy.service.d/low-range.conf
install -m 644 "$here/Caddyfile" /etc/caddy/Caddyfile
install -m 644 "$here/low-range@.service" "$here/low-range-backup.service" "$here/low-range-backup.timer" /etc/systemd/system/
install -m 755 "$here/deploy.sh" /usr/local/bin/low-range-deploy
install -m 755 "$here/backup.sh" /usr/local/bin/low-range-backup
cat > /usr/local/bin/low-range-admin <<'END'
#!/bin/bash
# The operator's tool, on the server's own file.
cd "/opt/low-range/$(cat /etc/low-range/active)" && exec runuser -u low-range -- env DATA_DIR=/var/lib/low-range /usr/bin/node --no-warnings server/admin.mjs "$@"
END
chmod 755 /usr/local/bin/low-range-admin

ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443
ufw --force enable
systemctl daemon-reload

low-range-deploy "${VERSION:-master}"
systemctl restart caddy          # with the domain, which it did not know when it was installed
systemctl enable --now low-range-backup.timer
echo
echo "Done. Open https://$domain/ once the domain points to this machine."
echo "Next: fill in OPERATOR and CONTACT in /etc/low-range/server.env, then run low-range-deploy."
