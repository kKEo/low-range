# Putting the game server on a Linode

This folder turns one Linode into a public game server. The server hands out the game itself, so players open one
address and nothing has to be installed. What the server does is described in the project's README, "Online games".

Everything runs in containers: the game server's image (`Dockerfile` at the top of the project), built by the workflow
`deploy-server` and kept in GitHub's registry, and Caddy as the proxy. Docker Compose runs them on the Linode
(`compose.yaml`); here, Podman runs the same files.

Tried so far: the image, the whole stack and the change from one version to the next, with Podman on a Mac (`make stack`).
`setup.sh` ran in an Ubuntu 24.04 container with Docker of its own, but not on a Linode yet, so watch its first run.

## Trying it here with Podman

```sh
make image          # build localhost/low-range:local
make container      # run the image alone at http://localhost:8400
make stack          # proxy and slots, as on the server, at https://localhost:8443; run it again for a new version
make stack-status   # which slot is on the air, and how busy each one is
make stack-down     # stop it; the data stays in Podman volumes
```

`make stack` keeps its settings in `.stack/` (`.env`, `server.env`), which git leaves out. It runs the same `deploy.sh`,
`status.sh`, `admin.sh` and `backup.sh` as the server, with `LOW_RANGE_DIR=.stack ENGINE=podman`. To drive robots through
the proxy: `NODE_TLS_REJECT_UNAUTHORIZED=0 node server/load.mjs --url https://localhost:8443/a/` (or `/b/`, the slot on the air).

## What you need

- **A Linode**: Ubuntu 24.04 LTS, in the region nearest to your players (Frankfurt for Central Europe). Take a
  **Dedicated CPU** plan: the physics runs a thousand times a second, and on a shared core other people's work shows up
  as trucks that stutter. 4 cores and 8 GB are plenty to begin with. A small shared plan will do for a first try among friends.
- **A domain name**, with an A record (and an AAAA record for IPv6) that points to the Linode.
- For players to publish tracks: a sign-in client at Google or Discord, or both. It costs nothing.

## Setting it up

Terraform can do steps 1 and 2: [infra/README.md](../infra/README.md). By hand:

1. Create the Linode with your SSH key. In Cloud Manager, under Firewalls, let in only TCP 22, 80 and 443, and
   switch on Backups. Point the domain to it.
2. Copy this folder over and run the setup as root:

   ```sh
   scp -r deploy root@<address>:
   ssh root@<address> bash deploy/setup.sh play.example.com
   ```

   It installs Docker with its Compose plugin from Docker's own package source, puts `compose.yaml` and the Caddyfile in
   `/opt/low-range`, sets the firewall and nightly backups, and puts the image `master` on the air. For another version:
   `VERSION=<commit hash> bash deploy/setup.sh ...`. Caddy fetches the certificate by itself.

   The image has to be in the registry first: run the workflow `deploy-server` on `master` once. GitHub offers it only when
   its file is on `master` (it builds the image even before the
   server is set up, and then stops with a word on what is missing). The registry keeps a new package private: under
   the repository's Packages, `low-range`, Package settings, make it public. Or keep it private and give `setup.sh` a
   token that may only read packages: `GHCR_TOKEN=<token> bash deploy/setup.sh ...`.
3. Fill in `/opt/low-range/server.env`: at least `OPERATOR` and `CONTACT`, which the terms and the privacy page show, and
   `INVITE_CODES` while only friends are to make games. Then `low-range-deploy`.
4. Open the address, make a game, and send somebody the link.

The terms and the privacy page (`server/pages.mjs`) say what the server does with data. They are not a lawyer's work:
have them checked before you open the server to everyone.

## A new version

```sh
sudo low-range-deploy            # the image master; or name a commit (its full hash) the workflow has built
```

Two copies can run at once, in the containers `low-range-a` and `low-range-b`. The new version starts in the free one;
when it answers, new visitors go there, and the old one gets SIGTERM: it takes no new games and stops when its last game
has ended, 90 minutes later at most. If the new version does not start, nothing changes. To go back, deploy the commit
before. Each slot is pinned to the image it fetched, so a tag that moves on does not change a running slot.

After a change to `compose.yaml` or the Caddyfile, run `setup.sh` again (it leaves the settings alone) and then
`low-range-deploy`. A changed proxy is started afresh, which ends the lines of the players in a game.

### Deploying from GitHub

The workflow `deploy-server` does the same at the press of a button: it runs the tests, builds the image, puts it in the
registry as `ghcr.io/kkeo/low-range:<commit>` (and `:<branch>`), and has the server put that commit on the air. It needs a key that can do nothing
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
`GAME_SERVER_HOST` (the machine's own address) and `GAME_SERVER_KNOWN_HOST` (the line that `ssh-keyscan -t ed25519 <address>`
prints). Not the domain: with a NodeBalancer in front (infra/) that leads to the balancer, which does not answer to SSH.

## Looking after it

```sh
low-range-admin                  # what there is to do
low-range-admin queue            # tracks that wait for the library
low-range-admin file <track>     # one track's file, to look at in the editor (Import)
low-range-admin approve <track> <version>   # the one you looked at; or: decline <track> <reason>
low-range-admin reports          # what players reported; hide <track> <reason> takes a track down
low-range-admin switch games off # no new games; also: uploads, contact
low-range-admin notice "Back at eight"
low-range-admin numbers          # games, drivers and tracks a day
```

- **Is it well?** `https://<domain>/healthz` answers 200 when it is: point a free uptime monitor at it. On the machine,
  `low-range-status` also tells which slot is on the air, how busy each worker is and by how much it is late. More than
  60 ms late, and the server sends new games elsewhere or turns them away by itself.
- **What was said**: `docker logs -f low-range-a` (or `-b`, or `low-range-caddy`). Neither the server nor the proxy writes
  down who visits.
- **Backups** are in `/var/backups/low-range`, one a night for two weeks. They belong on another machine too: install
  `rclone`, set up an Object Storage bucket, and put `BACKUP_TO=<remote>:<bucket>/low-range` into `/opt/low-range/backup.env`.
  A track file written by `low-range-admin file <track>` lands there too.
- **The data** is in the Docker volume `low-range_data`, which both slots share. `docker compose down -v` would delete it: don't.
- **Bringing one back**: stop both slots (`docker stop -t 5 low-range-a low-range-b`), then
  `docker run --rm -v low-range_data:/data -v /var/backups/low-range:/backups --entrypoint sh $(grep '^IMAGE_A=' /opt/low-range/.env | cut -d= -f2) -c 'gunzip -c /backups/<copy>.db.gz > /data/low-range.db && rm -f /data/low-range.db-wal /data/low-range.db-shm'`,
  and `sudo FORCE=1 low-range-deploy`. Try it once before you need it.
- **How many drivers does it carry?** `node server/load.mjs --url https://<domain> --drivers 32` from another computer.
  The limits on one address (12 games in ten minutes, 24 connections) hold for robots too, so more than 24 need several computers.

## Opening it to the public

| Stage | Settings | Go on when |
|---|---|---|
| Friends | `INVITE_CODES` set, joining by link | a week without a lost worker (`low-range-admin numbers`) |
| Closed test | codes handed out, uploads on | tracks and reports are dealt with within a day |
| Open test | `INVITE_CODES` empty, sign-in set up, terms checked | busy evenings stay below 60 % on every worker |
| For everyone | announced | |
