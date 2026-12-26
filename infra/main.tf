# The Linode the game server runs on, its firewall and backups, and the NodeBalancer in front of it, whose address is the
# one players know. Guide: README.md beside this file.
# What happens on the machine is not told here: on its first start it runs deploy/setup.sh, and new versions of the game
# come with low-range-deploy or the workflow deploy-server.
terraform {
  required_version = ">= 1.5"
  required_providers {
    linode = {
      source  = "linode/linode"
      version = "~> 4.11"
    }
  }
}

# The token comes from the environment: LINODE_TOKEN.
provider "linode" {}

# Linode offers locks only in the beta of its API.
provider "linode" {
  alias       = "beta"
  api_version = "v4beta"
}

locals {
  deploy = "${path.module}/../deploy"
  # What setup.sh needs beside it, and whether it is run.
  files = {
    "setup.sh"                 = "0755"
    "deploy.sh"                = "0755"
    "admin.sh"                 = "0755"
    "backup.sh"                = "0755"
    "status.sh"                = "0755"
    "compose.yaml"             = "0644"
    "caddy/Caddyfile"          = "0644"
    "low-range.env.example"    = "0644"
    "low-range-backup.service" = "0644"
    "low-range-backup.timer"   = "0644"
  }
  user_data = templatefile("${path.module}/cloud-init.yaml.tftpl", {
    domain = var.domain
    files  = [for name, mode in local.files : { name = name, mode = mode, content = base64gzip(file("${local.deploy}/${name}")) }]
  })
  everyone = ["0.0.0.0/0", "::/0"]
  balancer = ["192.168.255.0/24"] # where NodeBalancers call from; also in deploy/caddy/Caddyfile
  # Players come in by the balancer only.
  rules = {
    ssh   = { protocol = "TCP", ports = "22", from = var.ssh_from }
    http  = { protocol = "TCP", ports = "80", from = local.balancer }
    https = { protocol = "TCP", ports = "443", from = local.balancer }
    icmp  = { protocol = "ICMP", ports = null, from = local.everyone } # IPv6 does not work well without it
  }
}

resource "linode_firewall" "game" {
  label           = var.label
  inbound_policy  = "DROP"
  outbound_policy = "ACCEPT"

  dynamic "inbound" {
    for_each = local.rules
    content {
      label    = inbound.key
      action   = "ACCEPT"
      protocol = inbound.value.protocol
      ports    = inbound.value.ports
      ipv4     = length([for a in inbound.value.from : a if !strcontains(a, ":")]) > 0 ? [for a in inbound.value.from : a if !strcontains(a, ":")] : null
      ipv6     = length([for a in inbound.value.from : a if strcontains(a, ":")]) > 0 ? [for a in inbound.value.from : a if strcontains(a, ":")] : null
    }
  }
}

resource "linode_instance" "game" {
  label                = var.label
  region               = var.region
  type                 = var.type
  image                = "linode/ubuntu24.04"
  authorized_keys      = [trimspace(file(pathexpand(var.ssh_public_key_file)))]
  backups_enabled      = var.backups
  firewall_id          = linode_firewall.game.id # from the first second on
  interface_generation = "legacy_config"         # whatever the account's own default is
  private_ip           = true                    # the balancer reaches it here

  metadata {
    user_data = base64encode(local.user_data)
  }

  lifecycle {
    # The players' tracks are on this machine's disk. To take it down on purpose, see README.md.
    prevent_destroy = true
    # These only count on the first start. Without this, a change to a file in deploy/ would build the machine anew.
    ignore_changes = [metadata, authorized_keys, image]
    precondition {
      condition     = length(local.user_data) < 16384
      error_message = "The files for the first start are larger than the 16 KB Linode takes. Make the ones in deploy/ smaller, or copy them over with scp and run setup.sh by hand (deploy/README.md)."
    }
  }
}

# The way in. Its address stays the same for good, so the DNS records are entered once, whatever becomes of the machine
# behind it. Two things keep it: Terraform refuses to destroy it, and Linode refuses too, in Cloud Manager as well.
resource "linode_nodebalancer" "game" {
  label  = var.label
  region = var.region
  type   = "common"

  lifecycle {
    prevent_destroy = true
  }
}

resource "linode_lock" "balancer" {
  provider    = linode.beta
  entity_type = "nodebalancer"
  entity_id   = linode_nodebalancer.game.id
  lock_type   = "cannot_delete" # what is behind it may still be changed
}

# It hands the lines through as they are: the encryption is Caddy's, on the machine. On 443 it says first who is calling
# (PROXY protocol), since every player would otherwise have the balancer's address and share one address's limits. On 80
# Caddy only sends visitors on to https and answers for the certificate, whoever they are.
resource "linode_nodebalancer_config" "game" {
  for_each        = { "80" = "none", "443" = "v2" }
  nodebalancer_id = linode_nodebalancer.game.id
  port            = tonumber(each.key)
  protocol        = "tcp"
  proxy_protocol  = each.value
  algorithm       = "roundrobin"
  stickiness      = "none"
  check           = "connection"
  check_interval  = 5
  check_timeout   = 3
  check_attempts  = 2
}

resource "linode_nodebalancer_node" "game" {
  for_each        = linode_nodebalancer_config.game
  nodebalancer_id = linode_nodebalancer.game.id
  config_id       = each.value.id
  label           = var.label
  address         = "${linode_instance.game.private_ip_address}:${each.key}"
}
