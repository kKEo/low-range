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
`status.sh`, `admin.sh` and `backup.sh` as the server, with `LOW_RANGE_DIR=.stack ENGINE=podman`. For the dashboard at
`https://localhost:8443/admin/`, put an `ADMIN_TOKEN` into `.stack/server.env`, then `make stack`. To drive robots through
the proxy: `ADMIN_TOKEN=<the same> NODE_TLS_REJECT_UNAUTHORIZED=0 node server/load.mjs --url https://localhost:8443/a/` (or `/b/`,
the slot on the air). Without the token they count as players.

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
   `INVITE_CODES` while only friends are to make games. For the dashboard also `ADMIN_TOKEN` (below). Then `low-range-deploy`.
   `MODS` says which game mods a game may have: all of them when left empty, `none`, or names such as `horn,challenges`.
   A mod that misbehaves on the public server is taken out with it and `low-range-deploy`, without building another image.
   A name that is no mod stops the server at its start, with a word on which mods there are.
4. Open the address, make a game, and send somebody the link.

The terms and the privacy page (`server/pages.mjs`) say what the server does with data. They are not a lawyer's work:
have them checked before you open the server to everyone. **This matters more now that the server keeps a record of what players
do.** Three things the page cannot know, so look at them yourself: whether the legal basis it names is the right one for you,
which company hosts the machine, and whether that company copies the whole machine (see "The record of activity").

## A new version

```sh
sudo low-range-deploy            # the image master; or name a commit (its full hash) the workflow has built
```

Two copies can run at once, in the containers `low-range-a` and `low-range-b`. The new version starts in the free one;
when it answers, new visitors go there, and the old one gets SIGTERM: it takes no new games and stops when its last game
has ended, 90 minutes later at most. If the new version does not start, nothing changes. To go back, deploy the commit
before. Each slot is pinned to the image it fetched, so a tag that moves on does not change a running slot.

After a change to `compose.yaml` or the Caddyfile, run `setup.sh` again (it leaves the settings alone) and then
`low-range-deploy`. A changed proxy is started afresh, which ends the lines of the players in a game. Neither `low-range-deploy`
alone nor the workflow brings a new Caddyfile. So a server that was set up while the proxy let through 2 MB goes on turning
away tracks larger than that, until `setup.sh` is run on it again. Now the proxy lets through 8 MB, and the game server itself
turns away a track of more than 6 MB, in words of its own.

### A server from before the dashboard

Such a server needs `setup.sh` once more, **before** the first version with the dashboard goes on the air: `low-range-deploy`
and the workflow bring a new image, but not the new Caddyfile.

1. Look over `/opt/low-range/server.env`, which `setup.sh` leaves alone. Recording is **on unless `ACTIVITY_DAYS=0` is in
   there**. Add `ADMIN_TOKEN=<token>` for the dashboard, and `ACTIVITY_DAYS=<days>` if it is not to be 90.
2. Copy this folder over and run the setup again:

   ```sh
   scp -r deploy root@<address>:
   ssh root@<address> bash deploy/setup.sh play.example.com
   ```

   It ends by putting the image `master` on the air. To stay with the version that runs now, put `VERSION=<its commit>` in front
   of `bash`: the new Caddyfile works with older versions too.
3. Then the new version, as ever. If players are still in games on the copy before, it has to wait for them.
   When it starts, it writes `low-range.db` anew, once, for the servers before did not overwrite what players had deleted. That takes
   about a second for every 100 MB, needs that much room on the disk, and may hold up the games on the copy before for as long.

If you forget it, games go on and are recorded, but `https://<domain>/admin/` says "There is nothing at this address", pages
that tell of somebody driving alone get the same answer and tell nothing more until they are loaded again, and the proxy goes on
writing network addresses into its log when a line breaks, which the privacy page says it does not. Nobody is told of any of
this. Run `setup.sh`, and all is well from then on.

### Deploying from GitHub

The workflow `deploy-server` does the same at the press of a button: it runs the tests, builds the image, puts it in the
registry as `ghcr.io/kkeo/low-range:<commit>` (and `:<branch>`), and has the server put that commit on the air. It needs a key that can do nothing
but this. One command on your own computer sets up both sides, once the server is there:

```sh
make deploy-access                          # the server Terraform made
bash deploy/github.sh <address> <ssh key>   # another one, with the key that lets you in as root
```

It needs GitHub's `gh`, logged in. On the server it makes the account `deploy`, whose key can only run `low-range-deploy`. In
the repository it fills the environment `game-server`: the secret `GAME_SERVER_SSH_KEY`, the variables `GAME_SERVER_HOST` (the
machine's own address, since a NodeBalancer in front does not answer to SSH) and `GAME_SERVER_KNOWN_HOST`, you as the reviewer
who says yes to each deployment, and `master` as the only branch. Run it again after the server was replaced, or to change the key.

Then, for each new version: `gh workflow run deploy-server`, or Actions, deploy-server, Run workflow.

## Looking after it

```sh
low-range-admin                  # what there is to do
low-range-admin queue            # tracks that wait for the library
low-range-admin file <track>     # one track's file, to look at in the editor (Import)
low-range-admin approve <track> <version>   # the one you looked at; or: decline <track> <reason>
low-range-admin reports          # what players reported; hide <track> <reason> takes a track down
low-range-admin results <track>  # the best results that stand in its tables; "strike <number>" takes a player out of all tables for good
low-range-admin room             # how full the space for tracks is, and the 30 largest; "room 100" lists 100
low-range-admin delete <track>   # delete a track for good, or several; this cannot be undone
low-range-admin switch games off # no new games; also: uploads, contact
low-range-admin notice "Back at eight"
low-range-admin tuning           # how tough the trucks are, for whoever drives alone; "tuning set <name> <number>" changes it
low-range-admin numbers          # games, drivers and tracks a day
low-range-admin erase <player>   # take a player off the record of activity; the dashboard shows the whole line
```

- **Is it well?** `https://<domain>/healthz` answers 200 when it is: point a free uptime monitor at it. On the machine,
  `low-range-status` also tells which slot is on the air, how busy each worker is and by how much it is late. More than
  60 ms late, and the server sends new games elsewhere or turns them away by itself.
- **What was said**: `docker logs -f low-range-a` (or `-b`, or `low-range-caddy`). No visitor's name or network address is in
  these logs. What players do is in the record of activity (below), without addresses there too.
- **Backups** are in `/var/backups/low-range`, one a night for two weeks. They belong on another machine too: install
  `rclone`, set up an Object Storage bucket, and put `BACKUP_TO=<remote>:<bucket>/low-range` into `/opt/low-range/backup.env`.
  A track file written by `low-range-admin file <track>` lands there too, and stays until you delete it.
  The record of activity is not in them (below).
- **Room for tracks**: when they take 4 GB, no track can be saved until some are deleted. `low-range-admin room` says how much
  is in use and lists the largest, with their makers and whether they are in the library. `low-range-admin delete <track>`
  deletes a track with all its versions, or several when you name several; with `all` behind it (`delete <track> all`), every
  track of its maker. It does not ask first, and **it cannot be undone**: look at the track before (`show`, `file`). Games on it
  end within half a minute. `hide` and `ban` make no room. Whoever is to stay away is banned first, with `ban <track>`: after
  the deletion there is no track left to name them by.
- **The data** is in the Docker volume `low-range_data`, which both slots share. `docker compose down -v` would delete it: don't.
- **Bringing one back**: stop both slots (`docker stop -t 5 low-range-a low-range-b`), then
  `docker run --rm -v low-range_data:/data -v /var/backups/low-range:/backups --entrypoint sh $(grep '^IMAGE_A=' /opt/low-range/.env | cut -d= -f2) -c 'gunzip -c /backups/<copy>.db.gz > /data/low-range.db && rm -f /data/low-range.db-wal /data/low-range.db-shm'`,
  and `sudo FORCE=1 low-range-deploy`. Try it once before you need it. What players deleted since that copy is back then, whole
  accounts too.
- **How many drivers does it carry?** `node server/load.mjs --url https://<domain> --drivers 32` from another computer.
  The limits on one address (12 games in ten minutes, 24 connections) hold for robots too, so more than 24 need several computers.
  Put `ADMIN_TOKEN=<token>` in front, or the robots count as players in the dashboard.

## The dashboard

`https://<domain>/admin/` shows who plays what and how the server does: games and drivers now, every game, player and track with
the ways driven on a map, all events, and the server's own measurements and errors. It only looks; nothing can be changed there.

- **Switching it on**: make a token with `openssl rand -hex 24`, put it into `/opt/low-range/server.env` as
  `ADMIN_TOKEN=<token>`, and run `low-range-deploy`. Without a token there is no such page.
- **Signing in**: the token goes in once and holds for 12 hours, also while a new version comes on the air. "Sign out" ends that
  session, another `ADMIN_TOKEN` ends them all. After ten wrong tries an address may try once a minute.
- **Who has the token sees everything** that is on record of every player. Keep it as you keep the SSH key.
- **For scripts**: `curl -H "Authorization: Bearer <token>" https://<domain>/admin/data/now`. The questions are listed in
  `server/activityStore.mjs`.
- **Reading it**: days begin at midnight where you are. Robots are left out unless you switch them on. "Told by the page" means
  that somebody drove alone, which only their own page saw. A server that says nothing for 45 seconds is shown as stopped.

## The record of activity

What the dashboard shows is in `activity.db`, beside `low-range.db` in the volume `low-range_data`. `ACTIVITY_DAYS` says for how
long players' activity is kept (90 days if nothing is set), and the privacy page tells players the same number. The server's own
measurements, which name nobody, stay for 30 days by the minute and 400 days by the hour.

- **`ACTIVITY_DAYS=0` deletes the record** at the next start, not only stops it. Fewer days delete what is older, within minutes.
- **Size**: at most 1 GB; beyond that the oldest goes first. The dashboard says how large it is, under Server. One address
  gets only so much on record in a while, so that nobody can push out what others did; beyond that it plays on as ever, but not
  all of it is recorded ("Limits that were hit", under Server). A whole class behind one address may get there.
- **It is not in the nightly backup**, on purpose: what was deleted, by age or because somebody asked, must not live on in
  copies. Losing it loses no track and no account. Linode's own backups do copy the whole machine, the record included, and keep
  it for up to two weeks; the privacy page says that this may be. Without them (`backups = false` in
  [infra](../infra/README.md)) only the nightly copies are left, so send those elsewhere.
- **The files beside it** belong to it: `activity.db-wal` and `activity.db-shm` are SQLite's, and `activity.db-owed-...` holds
  what somebody asked to have erased and is not done yet. Never delete them one by one.
- **If the dashboard says that the record is damaged**, move it away. The server begins a new one by itself, within a minute:
  `docker exec low-range-a sh -c 'mkdir -p /data/damaged && mv /data/activity.db /data/activity.db-wal /data/activity.db-shm /data/damaged/'`
  (or `-b`, whichever `low-range-status` says is on the air; word that `-wal` or `-shm` is not there does not matter).
  Nothing deletes the old one: not its age, not a player who asks to be erased, not `ACTIVITY_DAYS=0`. So do it yourself when you
  have found the cause, at once when somebody asks to be erased, and at the latest after as many days as `ACTIVITY_DAYS` says:
  `docker exec low-range-a rm -r /data/damaged`
- **When a player asks to be erased**: whoever has an account can do it in the game ("Delete my account"). The others write to
  `CONTACT` with the name they drove under and when. Find them in the dashboard under Players (search for the name, then compare
  times, track, vehicle and browser, since anybody can type any name) and type the line their page shows, which is
  `low-range-admin erase <player>`. A player who did not agree to be recognised is somebody else in each tab, so do it for each
  visit they name.

## Opening it to the public

| Stage | Settings | Go on when |
|---|---|---|
| Friends | `INVITE_CODES` set, joining by link, `ADMIN_TOKEN` set; tell them that there is a record | a week without a lost worker (dashboard, Server) |
| Closed test | codes handed out, uploads on | tracks, reports and wishes to be erased are dealt with within a day |
| Open test | `INVITE_CODES` empty, sign-in set up, terms and privacy page checked by a lawyer, `ACTIVITY_DAYS` as short as will do | busy evenings stay below 60 % on every worker (dashboard, Server) |
| For everyone | announced | |
