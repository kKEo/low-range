# The Linode, with Terraform

This folder makes the machine the game server runs on: the Linode, its firewall and Linode's backups. On its first start
the machine takes the files of `deploy/` along and runs `deploy/setup.sh` by itself. New versions of the game do not come
from here, but with `low-range-deploy` or the workflow `deploy-server` ([deploy/README.md](../deploy/README.md)).

## Before the first time

1. **The image must be in GitHub's registry and public**, or the first start ends without a game: see "Setting it up" in
   [deploy/README.md](../deploy/README.md).
2. Make a token in Linode Cloud Manager, under your profile, API Tokens: Linodes and Firewalls read/write, Events and IPs
   read only. Keep it out of every file: `read -rs LINODE_TOKEN && export LINODE_TOKEN`, then paste it.
3. `cp terraform.tfvars.example terraform.tfvars`, and fill in the domain and your SSH key.

## Making it

```sh
cd infra
terraform init
terraform plan       # look at what it will make
terraform apply      # makes it, and from here on it costs money
```

It prints the DNS records to enter where the domain is kept, and the SSH command. The first start takes a few minutes more:

```sh
ssh root@<address> cloud-init status --wait            # "done", or "error"
ssh root@<address> tail -n 40 /var/log/cloud-init-output.log
```

If only the image was missing, put it in the registry and run `low-range-deploy` on the machine. Then fill in
`/opt/low-range/server.env`, as deploy/README.md says. Caddy fetches the certificate once the DNS records are right; to have it
try again at once: `docker restart low-range-caddy`.

## Afterwards

- **A bigger or smaller machine**: change `type`, then `terraform apply`. It restarts, which ends the running games.
- **A change in `deploy/`** does not reach a machine that is there already. Copy the folder over and run `setup.sh` again.
- **The state**, `terraform.tfstate`, is only on your computer, and git leaves it out. Keep a copy: without it Terraform no
  longer knows the machine is its own.
- **Taking it down**: the players' tracks are on its disk, so Terraform refuses. Copy `/var/backups/low-range` away, delete the
  line `prevent_destroy` in `main.tf`, and run `terraform destroy`.
