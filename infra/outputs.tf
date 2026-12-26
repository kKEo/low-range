locals {
  server = one([for a in linode_instance.game.ipv4 : a if !startswith(a, "192.168.")])
}

output "dns_records" {
  description = "To enter where the domain's DNS is kept. They are the balancer's, and stay the same for good."
  value = {
    A    = "${var.domain} -> ${linode_nodebalancer.game.ipv4}"
    AAAA = "${var.domain} -> ${split("/", linode_nodebalancer.game.ipv6)[0]}"
  }
}

output "ssh" {
  description = "To the machine itself: the balancer, so the domain too, does not answer to SSH."
  value       = "ssh -i ${trimsuffix(var.ssh_public_key_file, ".pub")} root@${local.server}"
}

output "game_server_host" {
  description = "For the variable GAME_SERVER_HOST of the workflow deploy-server."
  value       = local.server
}

output "address" {
  value = "https://${var.domain}/"
}
