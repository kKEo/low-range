locals {
  ipv4 = one([for a in linode_instance.game.ipv4 : a if !startswith(a, "192.168.")])
  ipv6 = split("/", linode_instance.game.ipv6)[0]
}

output "dns_records" {
  description = "To enter where the domain's DNS is kept."
  value = {
    A    = "${var.domain} -> ${local.ipv4}"
    AAAA = "${var.domain} -> ${local.ipv6}"
  }
}

output "ssh" {
  value = "ssh -i ${trimsuffix(var.ssh_public_key_file, ".pub")} root@${local.ipv4}"
}

output "address" {
  value = "https://${var.domain}/"
}
