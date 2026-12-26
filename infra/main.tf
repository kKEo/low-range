# The Linode the game server runs on, its firewall and its backups. Guide: README.md beside this file.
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
  # Each rule's sources, IPv4 and IPv6 apart, as the firewall wants them.
  rules = {
    ssh   = { protocol = "TCP", ports = "22", from = var.ssh_from }
    http  = { protocol = "TCP", ports = "80", from = local.everyone }
    https = { protocol = "TCP", ports = "443", from = local.everyone }
    http3 = { protocol = "UDP", ports = "443", from = local.everyone }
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
