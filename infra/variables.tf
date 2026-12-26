variable "domain" {
  description = "The address players open, for example play.example.com."
  type        = string
  validation {
    condition     = can(regex("^[a-z0-9.-]+\\.[a-z]{2,}$", var.domain))
    error_message = "Give the bare name in small letters, without https:// or a path, for example play.example.com."
  }
}

variable "ssh_public_key_file" {
  description = "The public half of the SSH key that may log in as root."
  type        = string
  validation {
    condition     = endswith(var.ssh_public_key_file, ".pub") && fileexists(pathexpand(var.ssh_public_key_file))
    error_message = "There is no such public key. Name a file that ends in .pub, or make a key with: ssh-keygen -t ed25519"
  }
}

variable "region" {
  description = "Where the machine stands. eu-central is Frankfurt; all: https://api.linode.com/v4/regions"
  type        = string
  default     = "eu-central"
}

variable "type" {
  description = "The plan. A dedicated one, since the physics stutters on shared cores. Changing it moves the machine to the new plan, which restarts it."
  type        = string
  default     = "g6-dedicated-2"
}

variable "backups" {
  description = "Linode's own backups of the whole machine, for an extra charge. The nightly copies of the tracks are made either way."
  type        = bool
  default     = true
}

variable "ssh_from" {
  description = "Networks that may reach SSH. Everyone by default, since the workflow deploy-server comes from GitHub's changing addresses; only keys are let in."
  type        = list(string)
  default     = ["0.0.0.0/0", "::/0"]
  validation {
    condition     = length(var.ssh_from) > 0 && alltrue([for a in var.ssh_from : can(cidrhost(a, 0))])
    error_message = "Give networks with their size, for example 203.0.113.7/32 for one address."
  }
}

variable "label" {
  description = "The name of the machine and its firewall in Cloud Manager."
  type        = string
  default     = "low-range"
}
