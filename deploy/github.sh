#!/bin/bash
# Lets the workflow deploy-server put new versions on the air: makes a key that can do nothing else, gives the server its
# public half, and sets in GitHub what the workflow asks for. Run on your own computer, once the server is there:
#   make deploy-access                          the server Terraform made (infra/)
#   bash deploy/github.sh <address> <ssh key>   another one, with the key that lets you in as root
# Running it again is safe: it makes a new key, and the one before no longer works. The key is kept nowhere but in GitHub.
set -euo pipefail
cd "$(dirname "$0")/.."
stop() { echo "$1" >&2; exit 1; }
infra() { terraform -chdir=infra output -raw "$1" 2>/dev/null; }

command -v gh >/dev/null || stop "GitHub's command line tool was not found. Install it from https://cli.github.com, then run: gh auth login"
gh auth status >/dev/null 2>&1 || stop "You are not logged in to GitHub. Run this first: gh auth login"
host=${1:-$(infra game_server_host || true)}
key=${2:-$(infra ssh | cut -d" " -f3 || true)}      # out of "ssh -i <key> root@<address>"
key=${key/#\~/$HOME}
[[ $host =~ ^[A-Za-z0-9.:-]+$ ]] || stop "There is no server yet. Make it first (cd infra && terraform apply), or name one: bash deploy/github.sh <address> <ssh key>"
[ -f "$key" ] || stop "There is no SSH key at \"$key\". Name the one that lets you in as root: bash deploy/github.sh $host <ssh key>"
repo=$(gh repo view --json nameWithOwner -q .nameWithOwner) || stop "GitHub does not know this project. Check \"git remote -v\", and that you may change the repository."

dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
ssh-keygen -q -t ed25519 -N '' -C "deploy-server of $repo" -f "$dir/key"

echo "Setting up the server $host ..."
# It answers with its own key, over a line that is already trusted: safer than asking around with ssh-keyscan.
hostkey=$(ssh -i "$key" -p "${SSH_PORT:-22}" -o StrictHostKeyChecking=accept-new "root@$host" bash -s <<END
set -euo pipefail
[ -x /usr/local/bin/low-range-deploy ] || { echo "The server is not set up yet: low-range-deploy is missing." >&2; exit 1; }
id deploy >/dev/null 2>&1 || adduser --disabled-password --gecos '' deploy >/dev/null
echo 'deploy ALL=(root) NOPASSWD: /usr/local/bin/low-range-deploy' > /etc/sudoers.d/low-range
chmod 440 /etc/sudoers.d/low-range
install -d -m 700 -o deploy -g deploy /home/deploy/.ssh
cat > /home/deploy/.ssh/authorized_keys <<'KEY'
restrict,command="sudo /usr/local/bin/low-range-deploy \"\$SSH_ORIGINAL_COMMAND\"" $(cat "$dir/key.pub")
KEY
chown deploy:deploy /home/deploy/.ssh/authorized_keys
chmod 600 /home/deploy/.ssh/authorized_keys
cut -d' ' -f1,2 /etc/ssh/ssh_host_ed25519_key.pub
END
) || stop "The server could not be set up. Check that you get in with: ssh -i $key root@$host, and that its first start is over: cloud-init status --wait"
known="$host $hostkey"

# Try the key as the workflow will use it, with a version that cannot be: the server has to refuse it by name.
[ "${SSH_PORT:-22}" = 22 ] && echo "$known" > "$dir/known" || echo "[$host]:$SSH_PORT $hostkey" > "$dir/known"
said=$(ssh -i "$dir/key" -p "${SSH_PORT:-22}" -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile="$dir/known" "deploy@$host" '?' 2>&1 </dev/null || true)
[[ $said == *"is not an image tag"* ]] || stop "The new key does not get through to low-range-deploy, so nothing was changed in GitHub. The server said: $said"

echo "Setting up GitHub, $repo ..."
# Every deployment waits for your yes, and only master may be deployed.
gh api -X PUT "repos/$repo/environments/game-server" --input - >/dev/null <<END
{"reviewers":[{"type":"User","id":$(gh api user -q .id)}],"deployment_branch_policy":{"protected_branches":false,"custom_branch_policies":true}}
END
gh api "repos/$repo/environments/game-server/deployment-branch-policies" -q '.branch_policies[].name' | grep -qx master || gh api -X POST "repos/$repo/environments/game-server/deployment-branch-policies" -f name=master >/dev/null
gh variable set GAME_SERVER_HOST --env game-server --repo "$repo" --body "$host" >/dev/null
gh variable set GAME_SERVER_KNOWN_HOST --env game-server --repo "$repo" --body "$known" >/dev/null
gh secret set GAME_SERVER_SSH_KEY --env game-server --repo "$repo" < "$dir/key" >/dev/null

echo "Done. To put a new version on the air: gh workflow run deploy-server, then say yes to it under Actions on GitHub."
