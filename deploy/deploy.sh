#!/bin/bash
# Puts a version of the game server on the air without ending anybody's game: it starts in the free slot, new visitors go
# there once it answers, and the old one stops when its last game has ended. If the new one does not start, nothing changes.
# Installed as /usr/local/bin/low-range-deploy. Run as root: low-range-deploy [image tag]   (master when left out)
# The tag is a commit the workflow deploy-server has built (its full hash), or master.
#
# Settings from the environment, for trying it out with Podman (make stack): LOW_RANGE_DIR (/opt/low-range),
# ENGINE (docker), PULL (1; 0 to use an image that is already here).
set -euo pipefail
dir=${LOW_RANGE_DIR:-/opt/low-range}
engine=${ENGINE:-docker}
ref=${1:-master}
[[ $ref =~ ^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$ ]] || { echo "\"$ref\" is not an image tag. Give a commit's full hash, or master." >&2; exit 1; }
[ -f "$dir/compose.yaml" ] || { echo "There is no $dir/compose.yaml. Run deploy/setup.sh first (deploy/README.md)." >&2; exit 1; }
cd "$dir"
mkdir .deploying 2>/dev/null || { echo "Another version is being put on the air just now. Wait until that is done (or, if none is, remove $dir/.deploying)." >&2; exit 1; }
trap 'rmdir "$dir/.deploying"' EXIT

compose() { "$engine" compose "$@" 2> >(grep -v -e 'Executing external compose provider' -e 'podman-compose(1)' >&2); }
setting() { sed -n "s/^$1=//p" .env | tail -n 1; }
running() { [ "$("$engine" inspect -f '{{.State.Running}}' "low-range-$1" 2>/dev/null || true)" = true ]; }
# Stops a slot with a signal: SIGTERM lets its games end first, SIGINT ends them now. It is not started again by itself.
retire() { "$engine" update --restart=no "low-range-$1" >/dev/null 2>&1 || true; "$engine" kill -s "$2" "low-range-$1" >/dev/null 2>&1 || true; }
healthy() { "$engine" exec "low-range-$1" node -e "fetch('http://127.0.0.1:8400/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))" >/dev/null 2>&1; }

image=$(setting IMAGE); image=${image:-ghcr.io/kkeo/low-range}
old=$(cat active 2>/dev/null || true)
[ "$old" = a ] && new=b || new=a

if running "$new"; then
	if [ "${FORCE:-}" != 1 ]; then
		echo "The version before this one still has games on it. Wait for them to end (low-range-status)," >&2
		echo "or end them now with: sudo FORCE=1 low-range-deploy $ref" >&2
		exit 1
	fi
	retire "$new" SIGINT
	for _ in $(seq 20); do running "$new" || break; sleep 0.5; done
fi

use="$image:$ref"
if [ "${PULL:-1}" = 1 ]; then
	if ! "$engine" pull -q "$use" >/dev/null; then
		echo "Could not fetch the image $use. Check that the workflow deploy-server has built it, and that this machine" >&2
		echo "may read it: make the package public on GitHub, or log in with: docker login ghcr.io (deploy/README.md)." >&2
		exit 1
	fi
	# Pinned to what was fetched, so that the slot keeps this version even if the tag moves on.
	digest=$("$engine" image inspect -f '{{if .RepoDigests}}{{index .RepoDigests 0}}{{end}}' "$use" 2>/dev/null || true)
	[ -n "$digest" ] && use=$digest
fi
slot=$(echo "$new" | tr a-z A-Z)
{ grep -v "^IMAGE_$slot=" .env || true; echo "IMAGE_$slot=$use"; } > .env.new && mv .env.new .env

compose up -d --no-deps --force-recreate "server-$new" >/dev/null
up=
for _ in $(seq 60); do
	if healthy "$new"; then up=1; break; fi
	sleep 1
done
if [ -z "$up" ]; then
	echo "The new version did not start, so the old one stays. What it said:" >&2
	"$engine" logs --tail 30 "low-range-$new" >&2 || true
	retire "$new" SIGINT
	exit 1
fi

was=$(cat caddy/active.caddy 2>/dev/null || true)
cat > caddy/active.caddy.new <<END
# Written by low-range-deploy.
(active_server) {
	reverse_proxy server-$new:8400
}
(active_redirect) {
	header Cache-Control no-store
	redir * /$new/ 302
}
(old_slot_gone) {
	@old path /$([ "$new" = a ] && echo b || echo a)/
	redir @old / 302
}
END
mv caddy/active.caddy.new caddy/active.caddy
# A proxy that has only just started may not take orders yet, so this is tried for a while.
taken=
for _ in $(seq 10); do
	if said=$({ compose up -d --no-deps caddy && "$engine" exec low-range-caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile; } 2>&1); then taken=1; break; fi
	sleep 1
done
if [ -z "$taken" ]; then
	echo "The proxy did not take the change, so the old version stays. What it said:" >&2
	printf '%s\n' "$said" | tail -n 20 >&2
	if [ -n "$was" ]; then printf '%s\n' "$was" > caddy/active.caddy; else rm -f caddy/active.caddy; fi
	retire "$new" SIGINT
	exit 1
fi
echo "$new" > active
if [ -n "$old" ] && [ "$old" != "$new" ] && running "$old"; then
	retire "$old" SIGTERM
	echo "Version $ref is on the air in slot $new. Slot $old stops when its last game has ended."
else
	echo "Version $ref is on the air in slot $new."
fi
