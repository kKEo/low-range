#!/bin/bash
# How each slot is: which one is on the air, and for each running one its games, drivers and how busy its workers are.
# Installed as /usr/local/bin/low-range-status.
set -uo pipefail
dir=${LOW_RANGE_DIR:-/opt/low-range}
engine=${ENGINE:-docker}
active=$(cat "$dir/active" 2>/dev/null || echo none)
for slot in a b; do
	state=$("$engine" inspect -f '{{.State.Status}} since {{.State.StartedAt}}, image {{.Config.Image}}' "low-range-$slot" 2>/dev/null) || state='not there'
	echo "Slot $slot$([ "$slot" = "$active" ] && echo ' (on the air)'): $state"
	if [ "$("$engine" inspect -f '{{.State.Running}}' "low-range-$slot" 2>/dev/null)" = true ]; then
		"$engine" exec "low-range-$slot" node -e "fetch('http://127.0.0.1:8400/healthz').then(r=>r.text()).then(t=>console.log('  '+t),e=>console.log('  It does not answer: '+e.message))"
	fi
done
