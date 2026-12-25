# Putting the game server on a Linode

This folder turns one Linode into a public game server. The server hands out the game itself, so players open one
address and nothing has to be installed. What the server does is described in the project's README, "Online games".

Tried so far: the server, the proxy's settings and the change from one version to the next, on a test machine with a
stand-in for systemd. `setup.sh` itself has not been run on a Linode yet, so watch its first run.

## What you need

- **A Linode**: Ubuntu 24.04 LTS, in the region nearest to your players (Frankfurt for Central Europe). Take a
  **Dedicated CPU** plan: the physics runs a thousand times a second, and on a shared core other people's work shows up
  as trucks that stutter. 4 cores and 8 GB are plenty to begin with. A small shared plan will do for a first try among friends.
- **A domain name**, with an A record (and an AAAA record for IPv6) that points to the Linode.
- For players to publish tracks: a sign-in client at Google or Discord, or both. It costs nothing.

## Setting it up

1. Create the Linode with your SSH key. In Cloud Manager, under Firewalls, let in only TCP 22, 80, 443 and UDP 443, and
   switch on Backups. Point the domain to it.
2. Copy this folder over and run the setup as root:

   ```sh
   scp -r deploy root@<address>:
   ssh root@<address> bash deploy/setup.sh play.example.com
   ```

   It installs Node.js 24 and Caddy from their own package sources, makes an account for the server that may do nothing
   else, sets the firewall and nightly backups, and puts the newest `master` on the air. For another version:
   `VERSION=<branch> bash deploy/setup.sh ...`. Caddy fetches the certificate by itself.
3. Fill in `/etc/low-range/server.env`: at least `OPERATOR` and `CONTACT`, which the terms and the privacy page show, and
   `INVITE_CODES` while only friends are to make games. Then `low-range-deploy`.
4. Open the address, make a game, and send somebody the link.

The terms and the privacy page (`server/pages.mjs`) say what the server does with data. They are not a lawyer's work:
have them checked before you open the server to everyone.

## A new version

```sh
sudo low-range-deploy            # the newest master; or name a commit, tag or branch
```

Two copies can run at once, in the slots `a` and `b`. The new version starts in the free one; when it answers, new
visitors go there, and the old one stops when its last game has ended, 90 minutes later at most. If the new version does
not start, nothing changes. To go back, deploy the commit before.

### Deploying from GitHub

The workflow `deploy-server` does the same at the press of a button, after the tests. It needs a key that can do nothing
but this. On the Linode, as root:

```sh
adduser --disabled-password --gecos '' deploy
echo 'deploy ALL=(root) NOPASSWD: /usr/local/bin/low-range-deploy' > /etc/sudoers.d/low-range && chmod 440 /etc/sudoers.d/low-range
install -d -m 700 -o deploy -g deploy /home/deploy/.ssh
ssh-keygen -t ed25519 -N '' -C deploy -f /root/deploy-key
echo "restrict,command=\"sudo /usr/local/bin/low-range-deploy \\\"\$SSH_ORIGINAL_COMMAND\\\"\" $(cat /root/deploy-key.pub)" > /home/deploy/.ssh/authorized_keys
chown deploy:deploy /home/deploy/.ssh/authorized_keys && chmod 600 /home/deploy/.ssh/authorized_keys
```

In the repository, under Settings, Environments, make `game-server`, and tick yourself as a required reviewer. Give it the
secret `GAME_SERVER_SSH_KEY` (the content of `/root/deploy-key`, which you then delete) and the variables
`GAME_SERVER_HOST` (the domain) and `GAME_SERVER_KNOWN_HOST` (the line that `ssh-keyscan -t ed25519 <domain>` prints).

## Looking after it

```sh
low-range-admin                  # what there is to do
low-range-admin queue            # tracks that wait for the library
low-range-admin file <track>     # one track's file, to look at in the editor (Import)
low-range-admin approve <track>  # or: decline <track> <reason>
low-range-admin reports          # what players reported; hide <track> <reason> takes a track down
low-range-admin switch games off # no new games; also: uploads, contact
low-range-admin notice "Back at eight"
low-range-admin numbers          # games, drivers and tracks a day
```

- **Is it well?** `https://<domain>/healthz` answers 200 when it is: point a free uptime monitor at it. On the machine,
  `curl -s localhost:8401/healthz` (or 8402) also tells how busy each worker is and by how much it is late. More than 60 ms
  late, and the server sends new games elsewhere or turns them away by itself.
- **What was said**: `journalctl -u 'low-range@*' -f`. Neither the server nor the proxy writes down who visits.
- **Backups** are in `/var/backups/low-range`, one a night for two weeks. They belong on another machine too: install
  `rclone`, set up an Object Storage bucket, and put `BACKUP_TO=<remote>:<bucket>/low-range` into `/etc/low-range/backup.env`.
- **Bringing one back**: stop both slots, unpack the copy to `/var/lib/low-range/low-range.db`, remove the `-wal` and `-shm`
  files beside it, `chown low-range` it, and start the slot named in `/etc/low-range/active`. Try it once before you need it.
- **How many drivers does it carry?** `node server/load.mjs --url https://<domain> --drivers 32` from another computer.
  The limits on one address (12 games in ten minutes, 24 connections) hold for robots too, so more than 24 need several computers.

## Opening it to the public

| Stage | Settings | Go on when |
|---|---|---|
| Friends | `INVITE_CODES` set, joining by link | a week without a lost worker (`low-range-admin numbers`) |
| Closed test | codes handed out, uploads on | tracks and reports are dealt with within a day |
| Open test | `INVITE_CODES` empty, sign-in set up, terms checked | busy evenings stay below 60 % on every worker |
| For everyone | announced | |
