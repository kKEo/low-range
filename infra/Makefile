# The deployed server: getting onto it, and looking after it. Run `make` to list the tasks.
# Nothing here deploys or restarts. The address and the key come from Terraform's output "ssh" (outputs.tf).

# Without a state Terraform prints a warning in place of the output, so only a line that is the ssh command counts.
SSH = $(shell terraform output -raw ssh 2>/dev/null | grep -E '^ssh -i [^ ;&|`$$]+ root@[0-9.]+$$')
export DO

# After an ssh command: 255 is ssh's own word for "no connection"; anything else comes from the command on the server.
LOST = { code=$$?; [ $$code != 255 ] || echo "The connection to the server failed or was lost. Check in Linode's Cloud Manager that the machine is running, that ssh_from in terraform.tfvars lets your address in, and that your SSH key is the one named there." >&2;

.DEFAULT_GOAL := help
.PHONY: help server ssh status logs admin

help: ## List the tasks
	@grep -E '^[a-z-]+:.*## ' $(MAKEFILE_LIST) | awk -F ':.*## ' '{printf "  make %-8s %s\n", $$1, $$2}'

server:
ifneq ($(origin SSH),command line)
	@command -v terraform >/dev/null 2>&1 || { echo "Terraform was not found. Install it from https://developer.hashicorp.com/terraform/install, then run this again." >&2; exit 1; }
endif
	@[ -n "$(SSH)" ] || { echo "Terraform knows of no server here. Run this on the computer that has terraform.tfstate, after \"terraform init\". If there is no server yet, make it with \"terraform apply\" (README.md)." >&2; exit 1; }

ssh: server ## Open a root shell on the server
	@$(SSH) || $(LOST) [ $$code != 255 ]; }

status: server ## Which slot is on the air, and how busy each one is
	@$(SSH) low-range-status || $(LOST) exit $$code; }

logs: server ## Follow the logs of the slot on the air (another container: make logs SLOT=a, b or caddy; stop with Ctrl-C)
	@case "$(SLOT)" in ""|a|b|caddy) ;; *) echo "There is no such slot. Use SLOT=a, SLOT=b or SLOT=caddy, or leave it out for the one on the air." >&2; exit 1;; esac
	@$(SSH) -t 'slot=$(SLOT); [ -n "$$slot" ] || slot=$$(cat /opt/low-range/active 2>/dev/null) || { echo "No version is on the air yet. Run low-range-deploy on the server first."; exit 1; }; docker logs -f --tail 100 "low-range-$$slot"' || $(LOST) [ $$code = 130 ] || exit $$code; }

admin: server ## Look over tracks and reports, turn switches (make admin DO="queue"; without DO: its commands)
	@$(SSH) "low-range-admin $$DO" || $(LOST) exit $$code; }
