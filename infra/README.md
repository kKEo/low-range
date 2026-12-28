# The Linode, with Terraform

This folder makes the machine the game server runs on: the Linode, its firewall and Linode's backups, and a NodeBalancer
in front of it. Players only ever meet the balancer:

    players -> NodeBalancer (address stays for good) -> Caddy on the Linode (encryption) -> slot a or b

On its first start
the machine takes the files of `deploy/` along and runs `deploy/setup.sh` by itself. New versions of the game do not come
from here, but with `low-range-deploy` or the workflow `deploy-server` ([deploy/README.md](../deploy/README.md)).

## Before the first time

1. **The image must be in GitHub's registry and public**, or the first start ends without a game: see "Setting it up" in
   [deploy/README.md](../deploy/README.md).
2. Make a token in Linode Cloud Manager, under your profile, API Tokens: Linodes, Firewalls, NodeBalancers and Account
   read/write, Events and IPs read only. The lock on the balancer needs Account, and a user without restrictions. That is
   a powerful token: let it expire soon, and make a new one next time. Keep it out of every file:
   `read -rs LINODE_TOKEN && export LINODE_TOKEN`, then paste it.
3. `cp terraform.tfvars.example terraform.tfvars`, and fill in the domain and your SSH key.

## Making it

```sh
cd infra
terraform init
terraform plan       # look at what it will make
terraform apply      # makes it, and from here on it costs money
```

It prints the DNS records to enter where the domain is kept (the balancer's), and the SSH command. SSH goes to the machine's
own address, since the balancer, and so the domain, does not answer to it. The first start takes a few minutes more:

```sh
ssh root@<address> cloud-init status --wait            # "done", or "error"
ssh root@<address> tail -n 40 /var/log/cloud-init-output.log
```

If only the image was missing, put it in the registry and run `low-range-deploy` on the machine. Then fill in
`/opt/low-range/server.env`, as deploy/README.md says. Caddy fetches the certificate once the DNS records are right; to have it
try again at once: `docker restart low-range-caddy`.

Linode's locks are a beta. If only `linode_lock.balancer` fails, everything else is there and works: take that block out of
`main.tf` until your account has them. Terraform still refuses to destroy the balancer.

Last, `make deploy-access` in the project's folder lets the workflow `deploy-server` put new versions on the machine.

## Getting onto the machine

In this folder, on the computer that has the Terraform state (the address and the key come from there):

```sh
make ssh                  # a root shell on the machine
make status               # which slot is on the air, and how busy each one is
make logs                 # follow what it says; another container: SLOT=a, b or caddy
make admin DO="queue"     # low-range-admin; without DO it lists its commands
```

Quotes go inside: `make admin DO='notice "Back at eight"'`.

## The balancer

- **What it is for**: its address never changes, so the machine behind it can be replaced without touching the DNS records.
  It does not make the game survive the loss of the machine: there is one, and the games and the tracks are on it. When it
  is down, so is the game, until it is back or a new one has the newest backup.
- **What keeps it**: `prevent_destroy` in `main.tf`, for Terraform, and a lock at Linode, for Cloud Manager and everything else.
  Its `region` and `type` cannot change either, since that would mean another balancer with another address.
- **Who is calling**: it says so to Caddy (PROXY protocol), which believes only addresses NodeBalancers call from. The firewall
  lets web traffic in from there only, so nobody gets past the balancer.

## Afterwards

- **A bigger or smaller machine**: change `type`, then `terraform apply`. It restarts, which ends the running games.
- **A change in `deploy/`** does not reach a machine that is there already. Copy the folder over and run `setup.sh` again.
- **The state**, `terraform.tfstate`, is only on your computer, and git leaves it out. Keep a copy: without it Terraform no
  longer knows the machine is its own.
- **Another machine behind the same address**: the players' tracks are on its disk, so Terraform refuses to destroy it. Copy
  `/var/backups/low-range` away, take `prevent_destroy` out of `linode_instance.game` only, run
  `terraform apply -replace=linode_instance.game`, bring the backup back (deploy/README.md), and put the line in again. The
  balancer finds the new machine by itself. The SSH address changes, and with it the variables of the workflow.
- **Taking everything down**: copy the backups away, take both `prevent_destroy` lines out, and run `terraform destroy`. The
  balancer's address is then gone for good.
