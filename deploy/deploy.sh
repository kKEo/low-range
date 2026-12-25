#!/bin/bash
# Puts a version of the game server on the air without ending anybody's game: it starts in the free slot, new visitors go
# there once it answers, and the old one stops when its last game has ended. If the new one does not start, nothing changes.
# Installed as /usr/local/bin/low-range-deploy. Run as root: low-range-deploy [commit, tag or branch]   (master when left out)
set -euo pipefail
ref=${1:-master}
[[ $ref =~ ^[A-Za-z0-9][A-Za-z0-9._/-]{0,99}$ ]] || { echo "\"$ref\" is not a commit, tag or branch." >&2; exit 1; }
exec 9>/run/low-range-deploy.lock
flock -n 9 || { echo "Another version is being put on the air just now. Wait until that is done." >&2; exit 1; }

repo=/opt/low-range/repo
old=$(cat /etc/low-range/active 2>/dev/null || true)
[ "$old" = a ] && new=b || new=a
port() { [ "$1" = a ] && echo 8401 || echo 8402; }

case $(systemctl is-active "low-range@$new" || true) in
	active|deactivating)
		if [ "${FORCE:-}" != 1 ]; then
			echo "The version before this one still has games on it. Wait for them to end (curl -s localhost:$(port $new)/healthz)," >&2
			echo "or end them now with: sudo FORCE=1 low-range-deploy $ref" >&2
			exit 1
		fi
		systemctl kill --signal=SIGINT "low-range@$new"
		for _ in $(seq 20); do [ "$(systemctl is-active "low-range@$new" || true)" = inactive ] && break; sleep 0.5; done
		;;
esac

git -C "$repo" fetch --quiet --prune --tags origin '+refs/heads/*:refs/remotes/origin/*'
commit=$(git -C "$repo" rev-parse --verify --quiet "refs/remotes/origin/$ref^{commit}" || git -C "$repo" rev-parse --verify --quiet "$ref^{commit}") || { echo "There is no version called \"$ref\"." >&2; exit 1; }
rm -rf "/opt/low-range/$new"
install -d -m 755 "/opt/low-range/$new"
git -C "$repo" archive "$commit" | tar -x -C "/opt/low-range/$new"
echo "$commit" > "/opt/low-range/$new/VERSION"

systemctl reset-failed "low-range@$new" 2>/dev/null || true
systemctl start "low-range@$new"
up=
for _ in $(seq 60); do
	if curl -fsS -o /dev/null --max-time 2 "http://127.0.0.1:$(port $new)/healthz" 2>/dev/null; then up=1; break; fi
	sleep 1
done
if [ -z "$up" ]; then
	echo "The new version did not start, so the old one stays. What it said:" >&2
	journalctl -u "low-range@$new" -n 30 --no-pager >&2
	systemctl kill --signal=SIGINT "low-range@$new" || true
	exit 1
fi

was=$(cat /etc/low-range/active.caddy 2>/dev/null || true)
cat > /etc/low-range/active.caddy <<END
# Written by low-range-deploy.
(active_server) {
	reverse_proxy 127.0.0.1:$(port $new)
}
(active_redirect) {
	header Cache-Control no-store
	redir * /$new/ 302
}
(old_slot_gone) {
	@old path /$([ $new = a ] && echo b || echo a)/
	redir @old / 302
}
END
if ! systemctl reload-or-restart caddy; then
	echo "The proxy did not take the change, so the old version stays." >&2
	[ -n "$was" ] && printf '%s\n' "$was" > /etc/low-range/active.caddy
	systemctl kill --signal=SIGINT "low-range@$new" || true
	exit 1
fi
echo $new > /etc/low-range/active
systemctl enable --quiet "low-range@$new"
if [ -n "$old" ] && [ "$old" != "$new" ]; then
	systemctl disable --quiet "low-range@$old"
	systemctl stop --no-block "low-range@$old"
	echo "Version ${commit:0:12} is on the air in slot $new. Slot $old stops when its last game has ended."
else
	echo "Version ${commit:0:12} is on the air in slot $new."
fi
