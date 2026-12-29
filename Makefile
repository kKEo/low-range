# Low Range: development tasks. Run `make` to list them.

PORT ?= 8377
HOST ?= 127.0.0.1
URL  := http://$(HOST):$(PORT)/

.DEFAULT_GOAL := help
.PHONY: help dev test labs starter-labs vehicles models built-in-models robot bench baseline site mods mod gold node online load admin podman image container stack stack-status stack-down deploy-access

help: ## List the tasks
	@grep -E '^[a-z-]+:.*## ' $(MAKEFILE_LIST) | awk -F ':.*## ' '{printf "  make %-13s %s\n", $$1, $$2}'

node:
	@command -v node >/dev/null 2>&1 || { \
		echo "Node.js was not found. Install Node.js 20 or newer from https://nodejs.org, then run this again."; \
		exit 1; \
	}

dev: node ## Start the dev server, which also saves lab tracks (another port: make dev PORT=8400; without game mods: MODS=none)
	@if lsof -nP -iTCP:$(PORT) -sTCP:LISTEN >/dev/null 2>&1; then \
		echo "Port $(PORT) is already in use. If that is this server, just open $(URL)"; \
		echo "Otherwise start it on a free port, for example: make dev PORT=8400"; \
		exit 1; \
	fi
	@node tools/serve.mjs --port $(PORT) $(if $(MODS),--mods $(MODS),) --host $(HOST)

test: node ## Run the physics, vehicle, model, world, terrain editor, lab, trail map, trail form, prop, nature, graphics, command, touch, driving-together, online game, game server, activity record, page report, dashboard, game mod, start card and baseline tests
	node test/physics.test.mjs
	node test/vehicles.test.mjs
	node test/upgrades.test.mjs
	node test/suspension.test.mjs
	node test/powertrain.test.mjs
	node test/driver.test.mjs
	node test/models.test.mjs
	node test/world.test.mjs
	node test/editor.test.mjs
	node test/labs.test.mjs
	node test/trail.test.mjs
	node test/trailForm.test.mjs
	node test/props.test.mjs
	node test/nature.test.mjs
	node test/graphics.test.mjs
	node test/commands.test.mjs
	node test/touch.test.mjs
	node test/together.test.mjs
	node test/online.test.mjs
	node test/server.test.mjs
	node test/activity.test.mjs
	node test/report.test.mjs
	node test/dashboard.test.mjs
	node test/mods.test.mjs
	node test/startCard.test.mjs
	node tools/mods.mjs test
	node test/baseline.test.mjs

labs: node ## Rebuild the list of lab tracks after adding or removing a file in labs/ by hand
	@node tools/labs.mjs index

vehicles: node ## Rebuild the list of vehicles after adding or removing a file in vehicles/
	@node tools/vehicles.mjs index

mods: node ## Rebuild the list of game mods after adding or removing a folder in mods/
	@node tools/mods.mjs index

mod: node ## Start a new game mod from a copy of the horn (make mod NAME=photo)
	@node tools/mods.mjs new $(NAME)

gold: node ## Measure the results to beat for gold in the challenges mod, for labs that are new or changed
	@node mods/challenges/measure.mjs

models: node ## List the models in models/ and check each against the size budget
	@node tools/models.mjs

built-in-models: node ## Write the models the simulator makes itself: the stock truck and the post
	@node tools/make-model.mjs

starter-labs: node ## Put back any missing starter lab (FORCE=1 writes them all afresh)
	@node tools/make-labs.mjs $(if $(FORCE),--force,)

online: node ## Run the game server for online games here, to try it out (needs Node.js 24; another port: PORT=8401; with a dashboard: ADMIN_TOKEN=<24 characters or more>)
	@PORT=$(if $(filter 8377,$(PORT)),8400,$(PORT)) node server/server.mjs

load: node ## Fill a game server of your own with robot drivers and measure it (make load URL=http://localhost:8400 DRIVERS=32)
	@node server/load.mjs --url $(if $(filter http://$(HOST):$(PORT)/,$(URL)),http://localhost:8400,$(URL)) --drivers $(or $(DRIVERS),32)

admin: node ## Look over players' tracks, turn the game server's switches, erase a player from the record (make admin DO="queue")
	@node server/admin.mjs $(DO)

robot: node ## A robot driver for company on a track, to try driving together alone (make robot LAB=steps CAR=swb; one that plays along: MODS=challenges)
	@node tools/robot.mjs $(if $(LAB),--lab $(LAB),) $(if $(CAR),--car $(CAR),) $(if $(KIT),--kit $(KIT),) $(if $(MODS),--mods $(MODS),) $(if $(NAME),--name "$(NAME)",) --port $(PORT) --host $(HOST)

bench: node ## Drive every lab start to its finish, without graphics, and print what happened (another vehicle: make bench CAR=swb; with upgrades: KIT=trail)
	@node tools/bench.mjs $(if $(CAR),--car $(CAR),) $(if $(KIT),--kit $(KIT),)

baseline: node ## Record how the truck drives now as the new baseline (after a change meant to alter the driving)
	@node tools/baseline.mjs --write

site: node ## Build the public site into _site/: the landing page, with the simulator in drive/ (GitHub Pages runs this)
	@node tools/site.mjs $(if $(SITE_URL),--url $(SITE_URL),)

# Containers, tried here with Podman. The server runs the same image with Docker Compose (deploy/README.md).
STACK := $(CURDIR)/.stack
STACK_ENV := LOW_RANGE_DIR=$(STACK) ENGINE=podman

podman:
	@command -v podman >/dev/null 2>&1 || { echo "Podman was not found. Install it from https://podman.io, start it (podman machine init, then podman machine start), and run this again."; exit 1; }
	@podman info >/dev/null 2>&1 || { echo "Podman does not answer. Start its machine with: podman machine start"; exit 1; }

image: podman ## Build the game server's container image with Podman (low-range:local)
	@podman build -q --build-arg "VERSION=$$(git describe --always --dirty --exclude='*' 2>/dev/null)" -t localhost/low-range:local . >/dev/null && echo "Built localhost/low-range:local."

container: image ## Run the image alone at http://localhost:8400, the server's data kept in a Podman volume (stop it with Ctrl-C)
	@podman run --rm -it --name low-range-try -p 8400:8400 -v low-range-try:/data -e PUBLIC_URL=http://localhost:8400 -e WORKERS=$(or $(WORKERS),1) localhost/low-range:local

stack: image ## Put the image on the air as on the server: proxy and slots a/b, at https://localhost:8443 (again: a new version, as low-range-deploy does)
	@mkdir -p $(STACK)/caddy $(STACK)/backups
	@cp deploy/compose.yaml $(STACK)/ && cp deploy/caddy/Caddyfile $(STACK)/caddy/
	@[ -f $(STACK)/.env ] || printf 'DOMAIN=localhost\nIMAGE=localhost/low-range\nHTTP_PORT=8080\nHTTPS_PORT=8443\nBACKUP_DIR=./backups\n' > $(STACK)/.env
	@[ -f $(STACK)/server.env ] || printf 'PUBLIC_URL=https://localhost:8443\nOPERATOR=Tried here\nCONTACT=nobody@example.com\nWORKERS=1\nDRAIN_MINUTES=5\n' > $(STACK)/server.env
	@$(STACK_ENV) PULL=0 FORCE=$(FORCE) bash deploy/deploy.sh local
	@echo "Open https://localhost:8443 (the certificate is Caddy's own, so the browser asks once)."

stack-status: podman ## How the slots of the stack are, as low-range-status says it on the server
	@$(STACK_ENV) bash deploy/status.sh

stack-down: podman ## Stop the stack and remove its containers (its data stays, in Podman volumes)
	@cd $(STACK) && podman compose down -t 5 2>/dev/null; rm -f $(STACK)/active $(STACK)/caddy/active.caddy

deploy-access: ## Let the GitHub workflow deploy-server reach the server Terraform made: a key of its own, and the settings in GitHub
	@bash deploy/github.sh
