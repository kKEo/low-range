# Low Range: development tasks. Run `make` to list them.

PORT ?= 8377
HOST ?= 127.0.0.1
URL  := http://$(HOST):$(PORT)/

.DEFAULT_GOAL := help
.PHONY: help dev test

help: ## List the tasks
	@grep -E '^[a-z-]+:.*## ' $(MAKEFILE_LIST) | awk -F ':.*## ' '{printf "  make %-5s %s\n", $$1, $$2}'

dev: ## Start the dev server (another port: make dev PORT=8400)
	@command -v python3 >/dev/null 2>&1 || { \
		echo "python3 was not found. Install Python 3, or serve this folder with any static file server."; \
		exit 1; \
	}
	@if lsof -nP -iTCP:$(PORT) -sTCP:LISTEN >/dev/null 2>&1; then \
		echo "Port $(PORT) is already in use. If that is this server, just open $(URL)"; \
		echo "Otherwise start it on a free port, for example: make dev PORT=8400"; \
		exit 1; \
	fi
	@echo "Low Range is at $(URL)  (Ctrl-C stops the server)"
	@python3 -m http.server $(PORT) --bind $(HOST)

test: ## Run the physics, world and terrain editor tests
	node test/physics.test.mjs
	node test/world.test.mjs
	node test/editor.test.mjs
