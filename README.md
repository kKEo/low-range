# Low Range

A 3D 4x4 simulator that runs in a web browser. You drive a body-on-frame truck with live axles over a
1 km² world: a proving ground with purpose-built obstacles, a river, trails with puddles and pools, hills and boundary mountains.
Next to the world there are **trail maps**, long winding trails to drive, and **test labs**: small pads with one kind of
obstacle each, for finding out what the truck can do on a given ground. Both are kept in the project and loaded when they are
opened. Players find the trail maps under **Track**; the test labs are listed with `make dev` only, and open anywhere by a link.

## Run it

The page uses ES modules, so it needs to be served over HTTP (opening `index.html` from disk will not work):

```sh
make dev             # or: npm start
```

Then open <http://127.0.0.1:8377/>. To use another port: `make dev PORT=8400`. Run `make` to list all tasks. No build step and no install: three.js r187 is vendored in `vendor/`, and the dev server (`tools/serve.mjs`) needs only Node.js 20 or newer.
The fonts come from Google Fonts; offline, the page falls back to system fonts.

Any static file server shows the simulator too, but only `make dev` lists the test labs and can save lab tracks into the project.

## The public site

`make site` builds what GitHub Pages serves into `_site/`: the landing page at the front and the simulator in
`drive/`. It stops with a list when a link in the site leads nowhere. To look at the result:

```sh
make site
python3 -m http.server 8401 --bind 127.0.0.1 --directory _site    # then open http://127.0.0.1:8401/
```

`.github/workflows/pages.yml` tests, builds and publishes it on every push to `master`, at
<https://kkeo.github.io/low-range/>. It needs one setting, once: on GitHub, **Settings → Pages → Build and
deployment → Source: GitHub Actions**. On the public site, terrain and labs are kept in the visitor's browser,
and there is no driving together: both need `make dev`. Game mods that do without a server work there too. Nothing about
visitors is recorded there, nor by `make dev`: only the game server keeps a record (see Online games).

## The start card

The page opens with a short card that says what is about to be driven, where and with whom: the rows **Track**,
**Truck**, **Game mods** and **Company**, and one main button, **Drive**. A row opens a sheet beside the card, or in
its place on a phone, and the choice is made there; **Truck** opens the garage. A choice that differs from what is
loaded waits: its row turns amber and says "Not loaded yet", and the main button says what it will do, **Load Pine forest
and drive** for example. One press loads it and puts you at the wheel; **Keep what is loaded** puts the choices back.
At the card's foot, **Edit terrain** (on a lab: **Edit lab**) opens the editor, **Controls** lists the keys, and
**Set-up** has graphics, nature, damage and full screen. `H` brings the card back while driving.

**Track** lists what there is to drive: the open world, the trail maps of the project and what is kept in this browser. With
`make dev` the other labs of the project follow under a heading of their own, **Test labs** (see Lab tracks).

Game mods has no row where the server offers none, and Company has none on a site without a server.

## Controls

| Key | Action |
| --- | --- |
| `W` `S` or `↑` `↓` | Throttle and brake. Hold the brake at a standstill for reverse. |
| `A` `D` or `←` `→` | Steer |
| `Shift` | Gentle pedal, for crawling |
| `Space` | Handbrake. On the move in 2H or 4H it locks the rear wheels for a handbrake turn (in 4H the front axle is let go while it is pulled); in 4L it holds all four. |
| `T` | Transfer case: 2H, 4H, 4L (low range needs less than 8 km/h) |
| `F`, `G` | Lock the front, rear differential |
| `B` | Air the tyres down, or back up |
| `M`, then `E` `Q` | Manual gearbox, shift up and down |
| `1` … `9`, `0` | Jump to an obstacle (on a lab track: to a start) |
| `C` | Camera: chase, driver's seat, bonnet, front axle, rear axle, overhead. Drag to look round, scroll to zoom. |
| `R` | Recover: back on your wheels, where you are or at the nearest place where the truck can stand, and repaired (see Damage) |
| `K`, `N`, `P`, `H` | ABS, sound, pause, help |
| `V` | Nature: trees only, bushes, undergrowth, realistic |
| `X` | Full screen |
| `L` | Terrain editor (on a lab track: the lab editor) |

A gamepad works too: left stick steers, the triggers are the pedals.

On a phone or tablet, held sideways, the controls are on the screen: a joystick comes to wherever the left thumb lands and
steers, the right thumb works the throttle and brake (the higher on the pedal, the harder), and the truck's switches are
above the pedals. Between the two stand the buttons of the game mods that are on, where they have any (see Game mods).
Drag the picture to look round and pinch to zoom. Drive fills the screen; an iPhone cannot do that for a
page, so there use Share, then Add to Home Screen, and open the game from its icon. The terrain editor still needs a mouse and a keyboard. To try it from your
own phone, serve at your computer's address, for example `make dev HOST=192.168.1.20`, and open that on the phone.

From the driver's seat the truck's own dashboard takes the place of the instruments on the page (on a phone they stay, since the dials are small there): speed, revs, gear,
transfer case, tyre pressure and warning lamps before you, roll, pitch and the driveline in the middle. The steering
wheel, levers and pedals move with what you do.

Someone is at the wheel, in every truck on the track: the hands go round with the steering wheel and let it slide through them
on big turns, and the right foot goes between throttle and brake. The right hand comes over to the lever for a shift, the transfer
case and the handbrake. The driver leans with slopes, braking and bends, looks into a bend, and looks round when backing up.
The driver is for show, and adds no weight to the truck. Of other players' drivers you see the steering, the leaning on slopes and
the looking into bends: pedals, levers and gears are not sent between pages.
In the garage the seat is empty.

## Damage

Hard hits wear the truck. A small truck seen from above, at the lower left, shows its eleven parts: the four wheels, the four
springs, the steering, the engine and the body. Each fills up, from green through amber to red, and is crossed out once it is
broken. On a touch screen the indicator is smaller, and there only once something is worn. It shows from the driver's seat too.

| Part | What wears it | Broken |
| --- | --- | --- |
| Wheel | Landing hard, a step or a rock taken too fast, a tree. From half on it wobbles | It comes off and rolls away. The truck limps on with that axle's differential locked (`F`, `G`) |
| Spring | The suspension hitting its stops | That corner sags |
| Steering | A front wheel hit from the front or the side. The truck then pulls to that side | The tie rod is gone, and the left front wheel goes its own way |
| Engine | The nose against something. From half on it loses power, and steams | It stops, and smokes |
| Body | Whatever hits it, but for the ground under its frame. It gets a dent where it was hit | It is wrecked: the bonnet springs up and the windows are gone. It still drives |

Driving the labs as their starts say does no damage to the stock truck. A drop of 2 m costs a wheel about a fifth, and a 50 cm step
at 54 km/h costs it the whole wheel. `R` repairs everything, and the truck stands for 1 to 5 seconds meanwhile, by how worn its
worst part was. A whole truck stands for 1 second, also with Damage switched off. Being recovered does no damage of its own: the truck is set down
softly, and where there is a rock under its floor, a tree in the way or the ground is too steep, it is put at the nearest better place, 3 m away at most.
In a timed run it counts as a recovery. Going to a start repairs it at once.

To be without, switch **Damage** off under **Set-up** on the start card. The choice is kept in the browser, and medals and best times
are the same with and without. In an online game the game decides: whoever makes it leaves **Trucks take damage** ticked, or not.
What breaks on a truck all the others there see too, with `make dev` as well: the wheel that comes off, the dents and the smoke.

### How tough the trucks are

The numbers behind this can be changed on the server the page comes from, without changing the code. They are in `tuning.json`
in the server's data folder; here that is `.data/tuning.json`, for `make dev` and `make online` alike. It names only what is to be
other than built in:

```json
{ "damage.wheel.takes": 6400, "damage.trees": 0.6 }
```

| Name | Built in | What it does |
| --- | --- | --- |
| `damage.<part>.from` | `wheel` 65000, `spring` 115000, `steering` 35000, `engine` 45000, `body` 32000 N | Only what a load has above this counts. Higher: small hits do nothing |
| `damage.<part>.takes` | `wheel` 3200, `spring` 1200, `steering` 2000, `engine` 18000, `body` 22000 N s | How much of that breaks the part. Twice as high: half the damage |
| `damage.trees` | 1 | The share of a tree's push that counts as damage. The crash itself stays the same |
| `damage.repair.least`, `damage.repair.most` | 1 s, 5 s | How long a scratch takes to repair, and a broken part. A whole truck that is recovered stands as long as with a scratch, and half a second at least, in which it sinks onto its wheels |

```sh
make admin DO="tuning"                            # all of them, and which are changed
make admin DO="tuning set damage.wheel.takes 6400"
make admin DO="tuning reset damage.wheel.takes"   # without a name: all of them
```

Then load the page again: a change counts for pages loaded after it. The dev server has it at once, the game server within half a
minute and without a start. Whoever is driving keeps the numbers they have, and an online game those it was made with. A mistake in the file stops nothing. A wrong name or a value
out of range is left out, and of a file that is not valid JSON nothing is taken. `tuning` says what to put right, and so do the start
card with `make dev` and the log of the game server. A page on GitHub Pages has no server behind it, and drives with the numbers as built in.

## Lab tracks

A lab is a level pad, 64 to 512 m across, with one obstacle or a short track on it, or a trail map. With `make dev`, pick
one under **Track** on the start card (`H` brings the card back while driving) and press the main button, which then reads
**Load Steps and drive**, for example; the address then reads `#lab=<id>`, so a lab can be bookmarked. Loading
takes a moment, because no world is generated.

**What players see.** A lab of the project is for players when it is a trail map: today those are Pine forest and one track of each other kind,
Boulder gully, Quarry ring, Fire break, Crossways and Trials ground. Every other one is
a **test lab**. The public site and the game server (`make online` as well) leave the test labs out of the list, and so does any
other server that shows the page; `make dev` lists them under the heading **Test labs**. The address opens them everywhere:
`#lab=steps` is Steps on the public site too, and there it stands in the list for as long as it is open. A test lab that was
changed in a browser stays under "Kept in this browser" there. The rule is `forPlayers` in `src/lab.js`.

| Lab | What is on it |
| --- | --- |
| Steps | Square steps of 20, 30, 40 and 50 cm on rock |
| Climbs | Gravel ramps at 20°, 25°, 30°, 35° and 40°, each 5 m high |
| Twist | Offset bumps 25, 40 and 55 cm high |
| Side slopes | Banks to drive along at 20° to 40° |
| Ridges and ditches | Ridges with 12°, 18° and 25° faces, ditches with 20° and 30° faces, 1 m high or deep |
| Mud | Troughs of mud 30, 50 and 80 cm deep |
| Wading | Fords 40 cm, 70 cm and 1 m deep |
| Puddles and pools | Puddles 5, 10 and 15 cm deep to take at speed, one under the left wheels only, pools 30, 50 and 70 cm deep, two with soft mud on the bottom, and one with holes in it |
| Surfaces | 100 m from a standstill on asphalt, gravel, dirt, grass and sand |
| Rocks | Rock fields with rocks up to 25, 40 and 60 cm |
| Ruts | Rutted tracks on grass, dirt, sand and mud, 7 to 30 cm deep, to follow and to steer out of |
| Muddy ruts | Dirt ruts with mud in them: shallow or deep, slippery or sticky, and one track with holes hidden under the mud |
| Logs | Logs of 20, 30 and 40 cm across the way, one at 45°, two a wheelbase apart, and ten small ones side by side |
| Roots | Lanes between trees with roots 8, 15 and 22 cm high, and stumps to keep between the wheels |
| Boulders | Single rocks up to 20, 35 and 50 cm to pick a line through, and a rock under each wheel track in turn |
| Forest trail | A rutted track through the woods with logs across it, roots, rocks and stumps; three straights of it are timed |
| Pine forest | A trail map (below): 640 m of winding trail with two hairpins, 19 m of climbs and two forks, timed from end to end |
| Boulder gully | A rock crawl (below): 240 m up a gully between banks of boulders, climbing 27 m, with slab after slab in the way |
| Quarry ring | A circuit (below): a gravel lap of 350 m with a rock here and there, raced over 3 laps |
| Fire break | A hill climb (below): 140 m of gravel that gain 35 m, as steep as 16° all the way |
| Crossways | A figure of eight (below): a lap of 460 m on hardpack dirt that crosses itself at a right angle, raced over 3 laps |
| Trials ground | A trials course (below): four gullies of 74 to 133 m side by side on one hillside, each with a start of its own |
| Wildlife | Woods, a lake, crags and a wallow, with the animals of each. Nothing is timed here. |

Each lane has a **start** (orange pennant) on a number key and a **finish** (two green pennants). Driving
from a start to its finish is a timed run: the name plate counts the seconds, and at the finish you are told
the time and the most roll and pitch on the way.

**Making your own.** **New lab**, at the foot of the Track sheet, asks for a name, the pad size, the grid and the
ground, and **Create and edit** opens the lab editor on a bare pad; tick "Start as a copy of the lab that is open"
to begin from that lab. The lab editor is the terrain editor (below) on the pad, with three additions:

- **Add start** puts a start where the view is centred, facing the way you look; **Set finish** gives the
  start added last its finish; **Remove** takes the last start away.
- **Save lab** writes the lab into the project as `labs/<id>.js`. From then on it is under **Track** for
  good, for every browser that opens this project with `make dev`; players see it there
  only when it is a trail map. Until you press it, your work is a draft in this browser: the Track sheet marks such a lab "This browser only", or "Unsaved changes" when the project has it as it was before.
- **Reset** goes back to the lab as it is saved in the project, or, while it is in this browser only, to the ground it had when
  it was made. Starts and finishes are not part of the ground: they stay as you left them.

A 0.25 m grid gives steps and ledges faces of about 60°; 0.5 m is enough for ramps, mud and long tracks,
and is the only one a pad of 384 or 512 m can have. The
**Block** tool makes steps, kerbs, logs and trenches of an exact height, and the **Ruts** tool lays a rutted
track.

**Where labs live.** `labs/<id>.js` holds one lab: its name, tip, pad, starts and the ground, as a module
that the page fetches only when the lab is picked. `labs/index.js` is the list; the dev server rebuilds it
on every save, and `make labs` rebuilds it after you add, rename or delete a lab file by hand. The name, the
tips and the starts in a lab file may be edited by hand. **Export** downloads the lab's file and **Import**
takes one in, so labs can be passed on. `make starter-labs` puts back any starter lab that is missing
(`FORCE=1` writes them all afresh from `tools/make-labs.mjs`).

**The bench.** `make bench` drives the truck from every start to its finish, without graphics, and prints
what happened:

```
Climbs             30° climb              4L locked              cleared in  11.0 s  roll  2°  pitch 34°
Climbs             35° climb              4L locked              stopped  13.1 m short  roll  2°  pitch 40°
```

A start may carry `"run"` (how the bench drives it: `mode` 2H, 4H or 4L, `locks`, `aired`, `throttle`, the
speed `cap` in km/h, `seconds`) and `"expect"` (`true`: the truck clears it; `false`: it does not). The tests
fail when a start no longer does what its lab expects, so a change to the truck that costs it a climb shows
up at once. Starts made in the editor have no `"expect"` and are only reported.

The bench driver steers straight at the finish. From a start that follows a road (`"follow"`, see Lanes) it follows that
road instead, and past the forks: it slows down for the bends, brakes where it has to, keeps to the speed `cap` and the
`throttle` of the run, and gets as many seconds as the road takes. So a trail map can be driven by the bench as it is.
A truck that slides out of the lane there has not cleared it: the drive ends, and the bench says how far along the road it left it
(`left it at 234 m`). In mud that happens from about 15 km/h: lower the `cap`.

**Lanes.** The timed run does not mind how the truck gets to the finish. Challenges and other game mods do (see Game
mods), and for them a start with a finish begins a lane. It is the straight line between the two, and as wide as the
ground suggests: so narrow that nobody drives round the obstacle. A start may say otherwise, in the lab's file:

- `"side"` is how far the middle of the truck may stray from the line, 1 to 10 m. The starter labs say it where holding
  a line is the point, as over the stumps to straddle, and where there has to be room to pick one, as between boulders.
- `"follow": true` makes the lane the road that leads from the start to the finish, one laid with the Ruts tool (below).
  The road may begin before the start, run on past the finish and have others branching off it, and it does not matter
  from which end it was laid. The start and the finish belong on it, or within 10 m of it. A road in pieces counts as one
  where their ends meet, or point at each other over a gap of 30 m at most, as a mud pit or a pool dug on it leaves one. Dug
  where a fork leaves the road, it cuts both, and the road still goes on in its own other piece, not in the fork. Where no
  road leads from the start to the finish, the lane is the straight line after all, and the lab editor says so. On a
  level pad say `"side"` too: the ground beside a road is as easy as the road there, so what it suggests is narrow.

  The lane is that one road: whoever takes another one that branches off it is out as soon as it is further away than
  `"side"`, also when it comes back later. And where two legs of the road run closer together than twice `"side"`, a truck
  that crosses from one to the other may be called out or not, so give such a road a smaller `"side"`.
- `"laps"`, a whole number from 1 to 50, makes the timed run a race over that many laps. It is for a start that says
  `"follow": true` on a closed road: one whose end meets its beginning. Put the finish a few metres behind the start. The
  first lap is from the start round to the finish, and every further one the whole ring, so the lane is as long as the
  whole race: the bench and the robots drive all of it, and a round of Challenges has the time for it.

  A lap counts for a truck that has gone round: it has to pass three marks in their order, a quarter, a half and three
  quarters of the way, before the finish counts. Backing into the finish, or standing on it, counts for nothing. The name
  plate reads `Lap 2 of 5 · 83.4 s`, every lap time is told as the lap ends, and at the end the whole time and the best
  lap. Without `"laps"` the run is over at the finish, however the truck got there. Where no closed road leads round, the
  start is timed once, and the lab editor says so. An older version of the simulator times one lap.

**Trail maps.** `src/trail.js` grows a lab from a recipe, through country that fits it. There are six kinds of track:

| Kind | The track | Pad, and about how long |
| --- | --- | --- |
| `trail` | One long way that winds from one edge of the pad to the other, with hairpins, and with forks that join it again | 256, 384 and 512 m: 0.6, 1.6 and 3 km |
| `crawl` | A Rock crawl: a short serpentine with hairpins of 10 m, twice as steep as a trail. It is a gully between banks of boulders, with slabs of stone in the way | 128 and 192 m: 0.25 and 0.6 km |
| `circuit` | A Circuit: a closed lap that bulges in and out round the middle of the pad, raced over 3, 5 or 10 laps. No turn is tighter than 17 m, and no part of it comes within 26 m of another | 128, 192 and 256 m: a lap of 0.2, 0.35 and 0.5 km |
| `eight` | A Figure of eight: a lap of two round loops, one smaller than the other as often as not, whose two straight runs cross at 75° or more. Raced over 3, 5 or 10 laps | 192 and 256 m: a lap of 0.43 and 0.65 km |
| `hill` | A Hill climb: one leg straight up a hillside, or down it, with a few bends of 25 m or more and no hairpin. It is 2.2 times as steep as its ground lets a trail be, and steep all the way | 192 and 256 m: 0.14 and 0.2 km |
| `trials` | A Trials course: several short sections side by side on one hillside, each a gully like a rock crawl with a start of its own. They go up and down by turns, and a path leads from each finish to the next start | 128, 192 and 256 m: 3, 4 and 6 sections, 0.21, 0.4 and 0.67 km in all |

**New trail**, at the foot of the Track sheet, asks for a name and the kind of track. What else it asks follows the kind: the size, the country, what the trail is made of, how it climbs
(Uphill, Downhill or Mixed), how much lies on it (Obstacles: None, Some, Many or Rough) and a seed, which **Roll the dice** changes. While you choose it shows the map from above, with a dot
at the start and a square at the finish, a strip with the height of the trail, and its facts: "2.6 km, climbs 150 m, 4 forks, 104 obstacles".
What lies on the trail stands on the map as bars, for logs, and dots.
The same seed with the same choices always gives the same map, so a seed you like can be noted and typed again.
**Create and edit** packs the map you see, which takes up to half a second, and opens it in the lab editor. From there it is
a lab like any other: edit it by hand, save it, export it, and **Reset** brings back the ground it was made with. Under **Track** it
stands by its kind and its name, as "Trail: Pine forest": among the trail maps once it is saved in the project, and until then under "Kept in this browser".
Cancel keeps nothing, until the button says "Saving the lab": then it is too late to cancel.

The lab **Pine forest** is a trail map too, a starter lab: `make starter-labs` grows it from a fixed recipe when its file is
missing. Written afresh after the generator has changed it is another trail: then run `make baseline` and `make gold`.
The same goes for the starter track of each other kind: **Boulder gully** (rock crawl), **Quarry ring** (circuit), **Fire break** (hill climb),
**Crossways** (figure of eight) and **Trials ground** (trials course). The seed of each was picked from 1 to 300 for what suits its kind: the gully with the
most bends, the lap with the most bends, the hill climb that sways the most, the eight that crosses itself at a right angle, and the course whose sections
grow longer from the first to the last. The stock truck, the short one and the truck from a model clear every lane of them, and the files say so.

The kinds of track are the rows of `KINDS` in `src/trail.js`: how each is laid, how steep and how tight it may be, and what it
goes with. The form takes its choices from there, and its words from `SAY` in `src/trailForm.js`, where its rules are. What a
driver picked stays when the kind changes, wherever the new kind goes with it. A map takes about 0.1, 0.2 and 0.4 s to make in the three sizes on a desktop
computer, and the page is never held up for much longer than 0.1 s at a time.

From the project's folder, this puts a trail map under **Track** without the page:

```sh
node --input-type=module -e "
import { newTrailDef } from './src/trail.js';
import { ROOT, writeLab, rebuildIndex } from './tools/labs.mjs';
await writeLab(ROOT, await newTrailDef({ name: 'My trail', size: 256, seed: 7, profile: 'uphill' }));
await rebuildIndex(ROOT);"
```

| In the recipe | What it can be |
| --- | --- |
| `kind` | The kind of track, `trail`, `crawl`, `circuit`, `eight`, `hill` or `trials`. Left out it is a trail |
| `size` | How wide the pad is, metres: one of those its kind has |
| `seed` | A whole number from 0 to 4294967295. Another one gives another map |
| `biome` | The country the trail runs through, see below |
| `ground` | What the trail is made of, see below |
| `profile` | `uphill`, `downhill`, or `mix`: up and down by turns. A circuit and a figure of eight have `mix` alone, for they come back to where they began, and so has a trials course, whose sections go up and down by turns; a hill climb goes up or down |
| `obstacles` | What lies on the trail: `none`, `some`, `many` or `rough`, see below. Left out it is `none`; the form begins with Many |

| Biome | The country |
| --- | --- |
| `pine-forest` | Hills with conifers, on grass and dirt |
| `mixed-woodland` | Rolling hills, dense with broadleaves, conifers and bushes between them, on grass and dirt |
| `rocky-upland` | Bare rock and gravel with ridges between the legs of the trail, and a few conifers |
| `marsh-meadow` | Nearly level grass with mud in its hollows, bushes, and a post here and there. The trail climbs little |

| Ground | The trail | At the steepest | In the rocky upland |
| --- | --- | --- | --- |
| `hardpack` | Dirt with light ruts | 9° | 12° |
| `rutted` | Dirt with deep ruts | 9° | 12° |
| `muddy` | Dirt with deep ruts and mud in them all along, now thin, now deep, and up to 24 mud pits in hollows beside it | 5° | 5° |
| `gravel-road` | Gravel with shallow ruts | 8° | 11° |

| Obstacles | One spot every | Logs, thick | Rocks, out of the ground | The ride |
| --- | --- | --- | --- | --- |
| `none` | | | | Nothing lies on the trail |
| `some` | 45 to 110 m | 16 to 30 cm | 18 to 28 cm | As on the trails of the open world: little changes, but flat out it costs eggs |
| `many` | 18 to 45 m | 18 to 35 cm | 20 to 34 cm | Any truck gets over it at a walk, and at 20 km/h on most trails. Whoever wants to be quicker steers round |
| `rough` | 14 to 32 m | 25 to 45 cm | 28 to 45 cm | At a crawl, in low range and locked. At 12 km/h one in sixteen goes over or off the trail, and more the faster it goes |

**A rock crawl** goes through the pine forest, the mixed woodland and the rocky upland, on hardpack, rutted dirt or gravel: mud lets
nothing climb that steeply, and the marsh is nearly level. It has no forks. It is up to 18° steep on dirt and 16° on gravel, and up to 23° and 21° in the
rocky upland. Its levels are its own:

| Obstacles | A slab every | Slabs, out of the ground | Slabs, across | The ride |
| --- | --- | --- | --- | --- |
| `none` | | | | The bare road, without boulders too |
| `some` | 2 to 4 m | 8 to 18 cm | 0.8 to 2.8 m | The stock truck gets through |
| `many` | 1.1 to 2.1 m | 10 to 28 cm | 0.8 to 3.6 m | The stock truck gets through in low range, locked, at a crawl |
| `rough` | 1.1 to 2 m | 18 to 42 cm | 1 to 3.8 m | Meant to be too hard: the stock truck seldom gets through, and with upgrades nobody promises it |

Banks of rock run along both edges of the road and across its end behind the start, so that no way leads round the slabs: boulders of 0.8 to 1.2 m so close
together that no truck gets out between them, 2 to 6 m of rocks of every size behind them, and rubble at their foot. The boulders leave 1.7 m free to either side of the middle. No slab lies within 14 m of the start and the finish.
The bench driver, which picks no line, took 24 different ones of 128 m: it got the stock truck through `many` on all of them, and through `rough` on 3. With the Rock crawler kit it got through `rough` on 14.

**A circuit** goes through every country and on every ground, mud and its pits too. The seed says how it bulges and which way round it is driven. The line stands in the
middle of its straightest stretch: the finish is on it, and the start 8 m past it. The road meets itself there without a step, and its ruts go on over the seam. The start follows
the road, 4 m to either side, and says `"laps"` (see Lanes): the form asks for 3, 5 or 10 in the place of Climb, and begins with 3. Laps are a matter of the start and not of the
ground, so they are not in the recipe: `generateTrail` takes them as `laps`. Nothing lies within 14 m of the line. The form begins with Some obstacles. The bench driver takes the
stock truck round a lap of 0.2 km in about 85 s on every ground, at the 8 km/h it holds on any trail map.

**A figure of eight** is a circuit in everything but its line: every country and ground, laps, and a line 28 m or more from the crossing along the way. The ground has one
height at every spot, so there is no bridge: both passes are at one height at the crossing, and level for 6 m to either side of it. Nothing lies on the road within 14 m of the
crossing, and no tree stands and nothing lies in the woods within 22 m of it, so that who comes to it sees the other way. The low poles of Challenges that would stand in the
other way are left out. In an online game the trucks of two drivers can meet there.

**A hill climb** goes through the pine forest, the mixed woodland and the rocky upland, on hardpack, rutted dirt or gravel. Its climb is spread evenly, where a trail has
pitches and rests between them: about 17° at the steepest on hardpack and rutted dirt, 15° on gravel, and up to 21° in the rocky upland, where a trail may be steeper as well.
It gains 34 to 50 m on the smaller pad and 52 to 73 m on the larger. The form begins with Uphill and without obstacles, for it is a sprint, and its facts say how steep it is.
Its start says to take low range and to lock both differentials, and the bench driver and the robots take it so: the stock truck gets up 140 m in about 30 s, and comes down
in 30 to 55 s.

**A trials course** has the countries, the grounds and the levels of obstacles of a rock crawl, and is as steep and as tight: every section is a gully between banks of boulders
with slabs in the way. Its sections lie in strips of their own, 24 m or more from one another, on a hillside that is 0.6 times as steep as a section may be at its steepest,
so each has pitches and gentler stretches between them, and no two have them at the same places. How far a section goes up or down, the seed says for each anew:
so a section is 60 to 75 m long on the smallest pad, up to 150 on the middle one and up to 165 on the largest. Each sways from side to side as far as its strip is wide, with turns of 9.5 m or
more. Where the truck starts and where it finishes a section is nearly level.

Every section is a road with a start of its own, "Section 1" and on, in their order on the number keys, each with a finish and a lane 4 m wide to either side. The tip
of a start says how long its section is, whether it goes up or down, and how steep it is. Whether the first goes up or down is up to the seed. The end of one section
and the beginning of the next lie side by side at one height, and a level path leads round from the one to the other, so that the course can be driven through: it shows as
a track without ruts, nothing stands or lies in it, and the gully of every section but the first is open behind its start. The path is not a road, and no lane follows it.
`generateTrail` gives the `sections`, each with its length, its climb and its heights, and the `paths`. The form shows every section with its number on the map, and their
heights one after the other.

On a trail, what lies there goes by the country: logs, roots and stumps in the woods; single rocks, slabs, strewn stones and gates of two rocks in the
upland; rocks and logs in the marsh. Some spots go right across, others leave a way round or between the wheels, and no two in a row are of
one sort. On a muddy trail they are further apart and lower. Nothing lies within 14 m of the start, the finish and the ends of a fork, and a few
larger rocks and fallen logs lie off the trail. The level changes nothing about the line and the ground: the same seed is the same trail with more or
less on it, but for the trees that make room.

Every biome goes with every ground. The stock truck gets to the finish on all of them in low range with both differentials
locked, and the mud slows it down without stopping it, at full throttle too. No map has more than 3,500 trees, bushes and things that lie there, so a
shared one has room for more: 4,000 is the most there.

The same recipe gives the same ground every time, as long as the generator is the same. The map itself does not depend on it:
its file holds the ground, 0.7 MB of it at 256 m and 2.8 MB at 512 m, like any lab's, and opens in simulators from before there
were trail maps. So it can be edited like any lab, and a later change to the generator leaves it alone. The recipe stays in the
file as a note, `"trail"`, of where the map came from.

A timed run may take either way at a fork. The lane that Challenges and other game mods hold a truck to is the trail itself,
and its forks lead out of it (see Lanes). The start's tip says so. A large map climbs high: from some 70 m up the country is
white, there as anywhere else, and the road is clear of snow.

Where the edge of a pad is not at the pad's level, as on a trail map, the hills are drawn on beyond it and come down to the
plain. As on any lab, the truck is put back before it gets there.

## Nature

**Nature**, under **Set-up** on the start card, or `V` while driving, says how much of the living world is drawn. The choice is kept
in the browser.

| Level | What is drawn |
| --- | --- |
| Trees only | The trees, as plain shapes. The lightest. |
| Bushes | Bushes, junipers and saplings too |
| Undergrowth | Ferns, tall grass, heather, wild flowers, reeds, mushrooms, small stones and fallen branches too. The default. |
| Realistic | Everything with leaves, needles and bark, moving in the wind; oaks, birches, spruces and pines instead of two kinds of tree; thicker undergrowth, and finer animals with fur; moss, lichen and soil on the rocks and logs |

In a wood in the open world, that is about 0.8, 1.2, 1.4 and 2.4 million triangles a frame, shadows included.

The numbers are for full graphics; light graphics keep a choice of their own, and start with trees only (see Graphics).

**Plants** grow where they belong: ferns and mushrooms under trees, flowers and tall grass in the open, reeds along
the water, heather on poor ground. They keep off the trails, the ways round their pools and the proving ground, follow the ground when it is edited, and
come up by themselves where trees are planted. They lie down under the truck and do not slow it. `src/flora.js` lists
them: where each grows, how thickly, how large. They are worked out from the place, so nothing of them is saved.

**Animals** live where they would (switch **Animals** off under **Set-up** to be without):

| Country | Who lives there |
| --- | --- |
| Woods | Brown bears, wolves, wild boar, songbirds |
| Edge of the woods, meadows | Roe deer, foxes, rabbits, hooded crows |
| Rock | Chamois, with buzzards circling above |
| Water and its banks | Trout, mallards, grey herons, and now and then a bear |
| Mud | Wild boar |

They feed, wander and keep to their group. When a truck comes near they look up, and when it comes nearer they make off, or
take wing. A truck standing still may come much closer than one at speed. `src/fauna.js` lists them, with what each likes
and how shy it is; to add one, add an entry there and its shape in `src/render/creatures.js`.

The animals are for show. They are no part of the physics, get out of every truck's way, and on a shared track each page has
its own. A lab pad has plants and animals once twelve trees stand on it; test pads stay bare.

## Graphics

**Graphics**, under **Set-up** on the start card, says how much work the picture may be. The choice is kept in the browser.

| Choice | What is drawn |
| --- | --- |
| Automatic | Light on a phone or tablet, full elsewhere. If full takes more than 40 ms a frame for four seconds of driving, it goes on without sun shafts and motion blur, and if that is not enough, it goes down to light, each for that visit. |
| Full | Up to 1.5 pixels per CSS pixel and a 2048 pixel shadow map |
| Light | One pixel per CSS pixel, a 1024 pixel shadow map, less dust, coarser ground from nearer by, plain trees beyond 60 m as simpler shapes without shadows, no blur behind the instruments, no engine or gearbox where the body hides them, a simpler look for ground and mud, no tree shadows beyond the near map, no tyre marks and no rings round wheels in water |

At Base camp light draws about 0.35 million triangles a frame, against 1 million for full, and in a wood 0.2 against 1.3. Below 20 frames a second the simulation cannot keep up
with the clock and runs slower than real time; the page then says so, and what may help. The levels are in `src/graphics.js`. None of it changes how a truck drives.

Full graphics have two **effects**, each with a switch of its own under Graphics. Light has neither, and a browser that cannot draw them goes on without.

| Effect | What it does |
| --- | --- |
| Sun shafts | Light stands in the air between trees and beside the truck, clearest towards the sun. The more shade the trees round the truck throw, the more of it shows; in the open the picture stays as it is. |
| Motion blur | The ground and the trees leave streaks with speed, and the wheels with their turning. The trucks themselves stay sharp. There is none in the editor or on pause. It starts switched off where the system asks for reduced motion. |

Both are laid over the finished picture by `src/render/lens.js`. With neither on, the scene goes straight to the canvas. Otherwise it is drawn into a target that three.js treats like the canvas,
so that colours, water and glass come out the same. **The shafts** look 40 m into the air in 8 steps, at half the resolution, and ask the sun's shadow map at each whether the sun gets there; that map
reaches 26 m round the truck. **The blur** goes by the depth of the picture: where a point is, and where it was a frame ago, given the camera then, and for the four nearest trucks the body and each wheel then.
The shutter is open for 12 ms whatever the frame rate, and no streak is longer than 2.5 % of the picture's width. Strength, steps and shutter are constants at the top of the file.
The haze that the shafts show in drifts in patches some 9 m large. On average it is as thick as an even one.

The rest has no switch. It is in the materials themselves, so it is there without the two effects as well:

| What | How it is drawn | With light graphics |
| --- | --- | --- |
| Ground | Each surface has a picture of its own with a relief (`src/render/soil.js`, painted in `grain.js`). Mud is clods with silty water standing between them; like a puddle it does not show how deep it is. | One look into the pictures, and mud without depth |
| Shade | Ruts, hollows and the ground under a truck get less light from the sky. Trees up to 120 m off throw shadows, from a second shadow map that is drawn again every 20 m or when a tree changes (`farShadows` in `world.js`). | No shadows far off |
| Tyre marks | On grass, dirt, gravel, sand and mud (`src/render/tracks.js`). They fade in three minutes, and go where the ground is changed. | None |
| Dirt | Mud and dust gather on a truck, and water takes them off up to where it reaches (`src/render/dirt.js`). Glass, lamps, cab and driver stay clean. | The same |
| Dust and water | Dust is dark in the shade and thins out towards the ground. Water ripples, and rings run out from wheels in it (`src/render/pools.js`). | Ripples, no rings |

Marks and dirt go by where the wheels are and how they turn, so other drivers' trucks have them too, and nothing more is sent for it. Each page reckons its own: whoever joins later sees a clean truck.
What is close to the camera costs most: mud that fills half the picture takes about twice as long to draw as a dirt road.

## Vehicles

**Truck** on the start card opens the garage, which has the vehicles at its top. Pick one, and the main button
reads **Load the short wheelbase and drive**, for example. The choice is part of the address, so
`#lab=steps&car=swb` opens the steps lab with the short-wheelbase truck.

The stock truck is built in (its spec is `STOCK` in `src/physics/config.js`). Every other vehicle is a small
file in `vehicles/` that names a vehicle to start from and lists what differs:

```js
export default {
  format: 'low-range-vehicle', version: 1,
  id: 'swb', name: 'Short wheelbase', tip: 'Two-door truck, 40 cm shorter between the axles.',
  base: 'stock',                       // or the id of another vehicle file
  paint: '#55693b',
  overrides: {                         // the shape of STOCK; only what differs
    chassis: { mass: 1650, ix: 1820, iy: 1950, iz: 665 },
    axles: [{ z: 1.14, k: 29900 }, { z: -1.21, k: 34600 }],
    features: { lockers: ['rear'] },   // what it is fitted with: transfer positions, lockers, ABS, air-down
  },
};
```

What follows from those values is worked out when the vehicle is built (`src/physics/build.js`): the spring
preload for its weight, its ride height, and where the body and its contact points sit over the axles. The
body keeps its overhangs and its middle is stretched or shortened to the wheelbase; wheels and axles are
drawn to the tyre size and the track. A name that is not a value a vehicle has, or a value out of range, is
refused with a message that names it.

After adding or renaming a vehicle file:

```sh
make vehicles                              # rebuild vehicles/index.js
make bench CAR=swb                         # drive it over every lab start
node tools/bench.mjs --car swb --expect    # write what it did into the labs, as what the tests expect of it
make baseline                              # record how it drives, next to the other vehicles
```

A lab start's `expect` is either `true` or `false` for the stock truck, or one answer per vehicle:
`{ "stock": true, "swb": false }`. `make test` drives every vehicle over every start and fails when one no
longer does what its labs expect.

Limits for now: two solid axles and four wheels, a wheelbase of 2.0 to 3.4 m, tyres of 36 to 46 cm radius.
The body shape itself is the stock one; other bodies wait for model loading.

## Upgrades

**Truck** on the start card opens the garage. Under the vehicles, pick parts for the one that is picked, or a
ready-made kit (Stock, Trail, Rock crawler), and see them on the truck at once. Drag it to look underneath. Everything
is free. The main button says what it will do, **Fit the Trail kit and drive** for example, and one press loads the
truck and puts you at the wheel. **Back** keeps the choice and returns to the card, where the Truck row says what is
fitted and the main button reads as it did in the garage.

| Option | Choices | What it does |
| --- | --- | --- |
| Lift | +5, +10 cm | More clearance under the body; a higher centre of gravity |
| Springs | soft, heavy duty | 20 % softer or 25 % stiffer, with dampers to match |
| Dampers | long travel | 6 cm more droop |
| Anti-roll bars | disconnected | The axles twist more easily; the body leans more |
| Tyres | 33, 35, 37 inch | More clearance under the axles; heavier and slower to spin up |
| Wheel spacers | +3, +5 cm a side | A wider stance, and room for wide tyres at full lock |
| Axle gears | 4.56, 4.88 | Win back the pull that big tyres take away |

What goes together is checked: 35 and 37 inch tyres need a lift, for example, and the message says so. Drop
brackets, longer bump stops and steering stops are fitted by themselves when they are needed. The choice is kept in
the address (`#lab=steps&kit=lift-5.tyres-35`), so a build can be bookmarked or shared, and other drivers see it.

`src/upgrades.js` holds the options and their values, as changes to a vehicle's spec, so they fit every vehicle.
With nothing picked the spec is left untouched. To drive the labs with a kit, without graphics:

```sh
make bench KIT=rock                        # or parts: make bench CAR=swb KIT=lift-5.tyres-35
```

## Driving together

Everyone who opens the same track from the same dev server sees the others' trucks, with their names over
them. Each page drives its own truck with its own physics and tells the server where it is twenty times a
second; the others draw it from those poses, about a tenth of a second behind. Trucks do not push each
other here: for that one computer must simulate them all, which is what the game server does (see Online games).

To try it alone, start the server and a robot driver for company, then open the track:

```sh
make dev
make robot LAB=steps CAR=swb        # in a second terminal: a robot drives slow circles on the steps lab
```

With `MODS=challenges` the robot also plays in matches (see Game mods).

To drive with someone on your network, start the server at your computer's network address and give them
that address. Anyone who can open the page can also save labs into the project, so do this on a network you trust.

```sh
make dev HOST=192.168.1.20          # your address; then both open http://192.168.1.20:8377/#lab=steps
```

**Company** on the start card has a field for your name and says who is on the track with you; its row reads
"Alone" or, for example, "2 others here". Drivers are put together by
track: every lab is one, the open world another. They must also be on the same ground: each page sends a
fingerprint of its ground, and a page whose ground differs (a lab with changes kept in one browser only) is
told so and drives alone until the lab is saved into the project. How worn a truck is its own page says, when it changes. The messages are described in
`src/together.js`; the server's part is `tools/drive.mjs`, on a small WebSocket implementation of its own
(`tools/ws.mjs`), so the project still has no dependencies.

## Online games

`server/` is a game server for the public internet. Everyone can make a game on a track of their choice: the open world,
any lab, a lab of their own, or one another player has shared. They hand on its link or its six-letter code, or let it
show under Open games. `make dev` stays what it was, a server for your own computer: never put that one on the internet.

```sh
make online                         # needs Node.js 24; then open http://127.0.0.1:8400/
make load DRIVERS=32                # in a second terminal: fills it with robots and says how it keeps up
```

To see what goes on there, start it with a token of your own (24 characters or more, for example from `openssl rand -hex 24`), and
open <http://127.0.0.1:8400/admin/>:

```sh
make online ADMIN_TOKEN=<token>
```

The robots of `make load` are left out there until you switch on *Robots too*.

- **The server drives every truck.** Pages send what their drivers do, 62 times a second; the server runs the physics and
  says 21 times a second where everyone is. Your own truck answers at once all the same, because the page drives it too, a
  little ahead of the server, and corrects itself when the server disagrees (`src/predict.js`). So a page
  cannot claim a place or a time it did not drive, and trucks can **push each other** (`src/physics/contact.js`), unless the game was made
  without that.
- **Damage** is the server's word as well, unless the game was made without. A page breaks its own truck at once, and where the server has
  it otherwise, the page takes over the server's truck. What a page says of damage is not listened to. The others get a small message
  when a truck is worn otherwise than before (`damage`, at most five times a second and truck while nothing breaks), and whoever comes
  later gets it with the list of drivers. A game without damage sends none of this.
- **The other trucks** are drawn from what the server says of them, a quarter of a second late or so. One within 8 metres of
  yours is drawn where it has got to by now, since that is where you bump into it, and it rides the ground there: its wheels go
  down into the ruts and up over the rocks and logs, and its body follows on its springs. Between 8 and 15 metres the one way
  goes over into the other.
- **Reloading or losing the line** gives you your truck back within half a minute.
- **Games** are under **Company** on the start card: join one with its code, make one on the track that is picked under
  **Track**, or join one of the open games. In a game the track and the mods are the game's, and their rows say so.
- **Tracks.** The Track sheet has three tabs here: *Trails*, with the open world, the trail maps and what is kept in this browser,
  *Player tracks* and *My tracks*. A game can be made on a test lab too: open it by its link first. Open a lab and press
  *Save this track* under *My tracks*. It is for you alone until you copy its link. Before
  anyone else drives a track the server checks it: its size, how much is on it, and that a truck can be driven on it. To
  get it into the library, *Player tracks*, drive one of its lanes to the finish in a game, sign in, and press *Publish*;
  whoever runs the server looks at it first. A later change is not shown there until it has been looked at too. A published track has gold
  medals to win in Challenges: the server measures the results to beat.
- **How large tracks may be.** A track may have a pad of up to 512 m and take 6 MB as it is sent: a trail map of 512 m has up
  to 2.7 MB, and 5.6 MB once all of its ground was worked over by hand. Whoever joins a game on it loads that much, or three
  quarters of it where the proxy packs it. Its list of roads, mud pits and pools may take 0.5 MB; as many
  of them as a shared track may have take 0.35 MB. One with a longer list is refused, also when a game on it is opened. An
  account may have 20 tracks and 40 MB, earlier versions included, which make room for new ones by themselves; one address may send
  12 tracks and 40 MB an hour. The server takes no more tracks when `low-range.db` has 4 GB, as much as a hundred full
  accounts. With the nightly copies of two weeks beside it that is about 50 GB of disk. To make room again,
  `make admin DO="room"` lists the largest tracks and `make admin DO="delete <track>"` deletes one for good, or all of its
  maker with `all` behind it; hiding a track or banning its maker frees nothing.
  The numbers are `ROOM` in `server/api.mjs`, `LIMITS` in `server/check.mjs` and `server/server.mjs`. **A proxy in front has a
  limit of its own**: the one in `deploy/caddy/Caddyfile`, `max_size`, is 8 MB. It has to stay above 6 MB for the largest
  tracks, and a server that is up already gets a changed one only when `setup.sh` is run on it again (`deploy/README.md`).
- **Without an account** you can do everything but publish. Your tracks then belong to your browser.
- **Game mods** are picked when a game is made, and hold for everyone in it. **The editor** is closed in a game.
- **A record of activity.** The server writes down who played what: games, drives with their sums, timed runs and the way over
  the ground (a point every two seconds), what drivers and players did, how the page ran on their device, and its own
  measurements and errors. What somebody drives alone, the page tells it (`src/report.js`). Players are known by the name they
  type, by their account if they have one, and by a fingerprint of a key that their tab makes up; a browser is recognised when
  it comes back only after a yes on the start card, where the question stands at the foot; the answer can be changed under
  **Set-up**. Network addresses are never written down. It is kept for 90 days in a file
  of its own, `activity.db`; `ACTIVITY_DAYS` sets another number, and 0 switches it off and deletes what was there. The server's
  privacy page (`server/pages.mjs`) tells players all this: whoever changes what is recorded changes that page too.
- **The dashboard** at `/admin/` shows it: now, games, players, tracks with the ways on a map, all events, and how the server
  does. It is there only when `ADMIN_TOKEN` is set, and opens only with that token. It changes nothing; to take a player off the
  record there is `make admin DO="erase <player>"`.

It also runs in a container: `make stack` tries the whole setup here with Podman, as Docker Compose runs it on the server.
How to put it on a Linode, bring new versions out without ending games, and look after it: [deploy/README.md](deploy/README.md).
The messages are described in `src/online.js`, the settings in `deploy/low-range.env.example`.

## Game mods

A game mod adds something to the game that a driver may want or not. Every mod is off until it is switched on under
**Game mods** on the start card and the main button, which then reads **Load Horn and drive**, is pressed; the address
then holds it (`#lab=steps&mods=horn`), so a bookmark or a link brings it along. While a mod is off, nothing of it is
loaded.

| Mod | What it adds |
| --- | --- |
| Challenges | Drive the timed lanes of a lab with ten eggs on board, for medals or in a match against others (see below) |
| Horn | `U`, or **Horn** on a touch screen, sounds the horn, and the other drivers on the track who have the mod on hear it |

Drivers with different mods can share a track: a driver without a mod sees the trucks of the others, and nothing
else of it. Whoever runs the server decides which ones it offers:

```sh
make dev MODS=none         # no game mods for anybody
make dev MODS=horn         # only the ones named
make online MODS=horn      # the game server takes the same; on a public one, MODS is set in its server.env
```

The dev server names a mod that is not there and starts without it. The game server does not start with a name that is
no mod, and says which mods there are: a slip of the pen would otherwise switch a mod off without a word.

**Challenges.** Ten eggs ride along on every timed lane. A knock harder than 1.5 g breaks one, and each further g
another; every broken egg adds 5 seconds to the time. Low poles mark the sides of the lane, which is a straight line or a
road (see Lab tracks, Lanes): leave it and the attempt does not count. `R` goes back to the start with ten fresh eggs.
There is a bronze medal for getting through, silver for ten whole eggs, and gold for beating the best result of the bench
driver. On the four lanes that it cannot clear, getting through is gold. Medals are kept in the browser, and stay there
while the mod is off. Of the project's labs players find six with timed lanes under **Track**, Pine forest and the starter track of each other kind; the test labs that have
some are listed with `make dev`, and open by their links elsewhere.

**Matches.** On the dev server, `J`, or **Match** on a touch screen, opens a match on the lab you are on, and the others
who have Challenges on press the same to join, also while it is on; the one who opened it begins. A match has 3, 5 or 7
rounds. In each round everyone drives the same lane at
the same time for 90 seconds, as often as they like, and the best attempt counts. A lane that takes longer, by its length,
by the result to beat or by what lies on it, gets as much more time, up to a quarter of an hour. That is not enough to crawl
along a Rough trail on a 512 m pad: there the round goes to whoever gets furthest. Trucks close to yours are drawn
see-through. The best three get 5, 3 and 2 points, everyone else who tried gets 1, and whoever is last picks the next
lane. On a trials course from the New trail form every section is a lane to pick. Reloading the page, to fit other upgrades for example, keeps your place and your points. To play without company,
start a robot or two:

```sh
make robot LAB=steps MODS=challenges NAME=Rosie
```

A robot drives as the lab says at first, and then faster. On a road that would take too long that way it is faster from the
first, and once it has slid off, slow. It steers round nothing, so on a trail with obstacles it goes only about as fast as they allow.

A match stays on one lab. The server (`mods/challenges/match.js`) keeps the clock and the points. Who counts the attempts
depends on the server:

- **In an online game the server referees.** It drives every truck, and has the rules of Challenges on each. It holds the
  trucks at the start while a round counts down, keeps each to the lane of the round, breaks the eggs and ends the attempts,
  at its own time. What a page says of an attempt is not read. Your page shows its own count at once, since it drives your
  truck a moment ahead of the server, and takes the server's where the two differ: an egg that only the server saw break
  goes at once, and one that only your page saw break is back when the attempt ends.
- **The best results stand in a table,** for each lane of a track and over all online games on it. It is in the mod's section of the Game mods sheet while you are in a game, with the
  first five and your own place; 50 are kept. Only attempts that the server counted go in, and only of players who are signed in and said yes when the start card asked them. The answer
  can be changed under **Set-up**, and a no takes your results out. Damage, vehicle and upgrades make no difference to the table. A track that is changed begins with an empty one. Driving
  alone outside a game does not count: make a game for *Only me* to get in. `make admin DO="results <track>"` lists them, and `DO="strike <number>"` takes a player out for good.
- **Not refereed there:** the medals, which a browser keeps for itself, and the robots, which play on the dev server alone.
- **On the dev server every page reports its own attempts,** for each drives its own truck and there is nobody to referee:
  only what cannot be true is refused. That will do among friends, and is no protection against cheats.

Without the eggs, full throttle is the quickest way over 21 of the 23 lanes that have an obstacle; with them, over
none. On the long trail of Pine forest the bench driver, which steers round nothing, does best at 32 km/h with three eggs left: steer round what lies there, and you beat it. Along a road the result to beat is
measured at every whole speed from 8 to 48 km/h, for which eggs break hangs on the speed, and the robots drive only at those. The numbers are in `mods/challenges/score.js`. The results to beat are in `mods/challenges/gold.js`:
`make gold` measures the labs that are new or have changed, your own ones too; another `"side"` for a lane is a change
as well. Until then a lab has no gold to win, and neither has a copy of a starter lab with other lanes. A driver whose page does
not run from the project's folder is told that silver is the most there. Tracks that players share are measured by the game server, once they are published
(see **What the server finds out about a track** below).
After `make baseline`, `make gold` also measures again the labs that the truck now drives differently, and `make test`
fails until it has.

**Making one.** `make mod NAME=photo` starts a mod in `mods/photo/` from a copy of the horn. A mod is a folder with
`mod.js`, which says what it is (`src/mods.js` lists the fields), and one or more of these parts:

- `rules.js` runs with the simulation, under Node as well as in the page: `export default (world) => ({ step(dt),
  event(e), command(cmd), message(m) })`. It can follow every truck and its timed run, and turn a driver's command down or put
  another in its place (`World.use` in `src/world.js`). What it finds it notes with `world.note`, for the other parts. In an
  online game the server has the rules too, on every truck it drives, and there they see what the server sees (see **Rules
  on the game server** below).
- `page.js` draws and listens: `export default (game) => ({ frame(dt, now), event(e), message(m), line(online), ground(),
  stop() })`. `event(e)` is told what happened to the driver's own truck, and what the mod's own rules noted of it. `ground()` is called when the driver comes back from the editor, after the rules were told `'ground'`:
  the ground and the starts (`game.zones`) may be other ones, so read again what was taken from them, and draw afresh
  what stands on the ground. `game` is put together in `pageGame` in `src/mods.js`, name by name,
  from what the page has for every mod (`mods.start` in `src/main.js`) and what is the mod's own (`src/modHost.js`).
- `server.js` passes messages between the drivers who have the mod on: `export default (room) => ({ join(driver),
  leave(driver), message(driver, m), run(driver, run), event(driver, data), close() })` (`tools/modRooms.mjs`). The last
  two are called on the game server alone, which drives the trucks: `run` when it has timed a run of that driver, with
  `{ zone, lane, outcome, time, recoveries }`, and `event` with what the mod's rules noted of that driver's truck there.
- `robot.js` is what the robot driver does with the mod: `export default (bot) => ({ message(m), drive(dt), event(e) })`
  (`tools/robot.mjs`). `drive(dt)` returns true when it drove the truck for this frame, and `event(e)` is told what a page
  part is told, of the robot's truck.

- `track.js` finds something out about a track that is published, once, on the game server: `export default ({ terrain, over }) => data`
  (`server/measure.mjs`). See **What the server finds out about a track** below.

Every function may be left out. A mod may bring its own tests in `test.mjs`; `make test` runs them. After adding or
removing a folder by hand, `make mods` rebuilds the list; the dev server does it too when it starts.

**What a mod may use.** Each part is handed the simulator as it is, and can reach far into it. What a mod may count on
is less: the names in the tables below. `API` in `src/mods.js` lists the same names, and `make test` fails when the
code, that list and these tables do not say the same. Whatever else can be reached is the simulator's own, and changes
without a word. `version` in `mod.js` is counted up when a name is taken away or comes to mean something else, and a
mod of another version is not loaded; a name that is added leaves it as it is.

The rules get the `world` (`src/world.js`), in the page as on the bench and in a robot:

| `world` | What the rules may count on |
| --- | --- |
| `vehicles` | The trucks. A truck's place in the list is the `car` of the events and the commands. Each has a `chassis` with where it is (`px`, `py`, `pz`) and how fast (`vx`, `vy`, `vz`), and its `heading`, `speed` (m/s) and `kmh` |
| `runs` | For each truck the timed run it is on, or `null`: its `zone` (the start it began at), its `state` (`'ready'`, `'running'` or `'done'`) and its `time` in seconds |
| `ground` | The ground, which is asked (see the first rule below), and `ground.zones`, the starts: each has a `name`, `x`, `z` and `heading`, and where a timed lane begins a `goal` (`[x, z, radius]`) |
| `lab` | The lab track that is driven on, with its `id` and `name`, or `null` in the open world |
| `lanes` | The timed lanes as they are now, one for every start with a finish; none in the open world. Each is plain data, in metres: `index` (the start's place in `ground.zones`), `name`, `path` (the way as points `[x, z]` from the start to the finish: two for a straight lane, more for one that follows a road), `road` (whether it is a road), `far` (how far along the way each of those points is), `length`, `side` (how far the middle of the truck may stray from the way) and `reach` (how near to the finish the run ends). The lane of a race over laps has `laps` and `lap`, how many metres one of them is, and its way goes round that often (see Lanes) |
| `time` | Seconds the world has run |
| `note(id, data, car)` | Note something of truck `car` (0 when left out) for the mod's other parts, under the mod's `id`: that an egg broke, or how an attempt ended. The page part's `event(e)` gets it as `{ type: 'mod', mod, car, data }`, and on the game server the server part's `event(driver, data)`. `data` is plain data, and small: there it crosses from one thread to another |

| `e.type` | When `event(e)` of the rules is told |
| --- | --- |
| `'run'` | A timed run ended: `e.car`, `e.outcome` (`'cleared'` or `'failed'`) and `e.run` |
| `'edge'` | A truck went off the map and was put back at the first start: `e.car`, `e.zone` |
| `'broke'` | A part of a truck broke: `e.car`, and `e.part` with its `id` (`'wheel-fl'`, `'engine'`) and its `name`. Only where damage is on, in an online game as its maker chose; there the rules on the server are told of it too |
| `'start'` | A truck was put at a start: `e.car`, `e.zone` |
| `'moved'` | A truck was put somewhere without being driven there, as by the server's correction in an online game: `e.car`. Its speed may jump with it |
| `'ground'` | The ground, the water on it or its starts were changed under the trucks, as in the editor: what the rules worked out from the ground is out of date |

Two functions of `src/lanes.js` go with the lanes, and a mod may import them. `where(lane, x, z, from, out)` writes into
`out` how far along a lane a truck at `x`, `z` is and how far off it; `from` is how far along it was the last time, and it
is made to be asked on every step. `spot(lane, s, out)` writes the place `s` metres along a lane, and which way it runs
there.

The page part gets `game`. Its `event(e)` is told `'run'`, `'edge'` and `'broke'` only, and what the mod's own rules noted (`'mod'`,
with `e.data`), and all of it only of the driver's own truck.

| `game` | What it is |
| --- | --- |
| `world` | The world of this page, as the rules get it |
| `vehicle` | The driver's own truck, one of `world.vehicles` |
| `car` | Its place in that list, to tell it from the others in what the rules say |
| `terrain` | The ground: `world.ground` under another name |
| `lab` | The lab track that is driven on, or `null` in the open world |
| `zones` | The starts as they are now. Ask each time: the editor makes a new list |
| `lanes` | The timed lanes as they are now, as the rules get them (`world.lanes`). Ask each time: the editor changes the ground they are on, and their starts |
| `driving` | Is the driver at the wheel just now, and not on the start card or in the editor? |
| `driver` | The driver's name as it is now |
| `light` | Are the graphics light just now? The driver can change them at any time, and the page turns them down by itself where full is too slow, so ask each time. What a mod draws should be plain then, and cast no shadow where it is small |
| `server` | Where the page is: `'game'` in an online game on the game server, `'dev'` on the dev server, and `null` otherwise, as on a site without a server and on the game server outside a game. It says what to tell a driver who has no line, and whether a button that needs one is of any use |
| `send(cmd)` | Send a command for the driver's truck, as a key does (`src/commands.js`). Returns `null` when it was done, or why not |
| `toast(text, seconds)` | A line on the dash |
| `behind()` | The camera at once behind the truck, after it was put somewhere else |
| `drive()` | Take the driver to the wheel, if the start card is still up |
| `others` | The other drivers' trucks: `others.size`, and `others.at(id)` for where one is (`{ x, y, z }`), or `null` |
| `play(fn)` | `fn(ctx, out)` makes a sound with the Web Audio API, once the driver has the sound on |
| `THREE` | The three.js the page draws with |
| `layer` | An element over the view, for panels. It lies over the touch controls as well: where the page's `body` has the class `touching` they are on the screen, and a mod's styles keep its panels clear of them, as those of Challenges do |
| `card` | A section in the Game mods sheet of the start card, under the mod's line |
| `scene` | A group in the scene, for what stands on the ground. It goes with `layer` and `card` when the mod stops with an error |
| `rules` | What the mod's `rules.js` made for this page's world, or `null` |
| `net` | The line to the mod's part on the server: `net.online`, `net.me` (this driver's `id` there, 0 without a line), and `net.send(m)`, which returns false when there is no line |
| `key(code, fn, { label })` | Call `fn` when this key goes down while driving. Returns false for a key that the game or another mod has. On a touch screen there are no keys: there a key with a `label`, such as `'Horn'`, is a button, and one without cannot be reached. A label is plain text, cut off after 12 characters. There is room for four buttons, for all mods together: a further key gets none, and the console says so |
| `listen(el, type, fn)` | Listen to an element of the mod's own. An error in `fn` ends the mod, not the game |
| `lockEditor(why)` | Keep the driver out of the editor, with a word why; `null` lets them back in |
| `fadeOthers(near)` | Draw other trucks see-through while they are this near, in metres; 0 for never |
| `store` | What the mod keeps in this browser: `store.get(key, otherwise)` and `store.set(key, value)`. It stays while the mod is off |
| `line` | The page's own: `line()` gives the line that `net` sends over. Kept for the host; a mod sends with `net.send` |
| `release` | The page's own: `release(id)` lets the driver back into the editor and ends the fading for a mod that stopped. Kept for the host; a mod calls `lockEditor(null)` and `fadeOthers(0)` |

The server part gets a `room`: the drivers on one track who have the mod on.

| `room` | What it is |
| --- | --- |
| `name` | The track: `'lab-steps'` or `'world'` on the dev server, the game's code on the game server |
| `server` | `'dev'` on the dev server, where every page drives its own truck, and `'game'` on the game server, which drives them all and has the mod's rules on each. It says whose word counts |
| `drivers` | A Set of `{ id, key, name, car, kit, pose, account }`. `account` is a name for a player that is the same each time they come and says nothing else about them. Only whoever is signed in on the game server and agreed to have results kept and shown has one; for everybody else, and on the dev server, it is `''`. `key` stays the same when a driver reloads the page; `pose` is the newest one (`src/together.js`), or `null` |
| `lab()` | Resolves to the lab as its file has it, or to `null` in the open world and for a lab that is only in a browser |
| `lanes()` | Resolves to the timed lanes of that lab, the same as `world.lanes` of a page on it, or to an empty list. On the game server they come from where the ground is: to build it once more would hold up everybody's game |
| `send(driver, m)` | A message to one driver's page part |
| `tell(m, except)` | The same to all of them, or to all but one |
| `rule(driver, m)` | Plain data for the mod's rules on that driver's truck, where the server drives it: their `message(m)` gets it between two steps. On the dev server it does nothing |
| `note(what, data)` | Something for the game server's record of activity, for example that a match is over; the dashboard shows it among the events of the game. A list `table` in the data may name drivers by their `key`, and the record gets the drive of each in its place, so give no names. On the dev server it does nothing |
| `store` | What the mod keeps on this track on the game server, over all games on it (see **What a mod keeps on the server** below). On the dev server it keeps nothing |
| `every(ms, fn)` | A timer that ends with the room |

The robot part gets a `bot`:

| `bot` | What it is |
| --- | --- |
| `world` | The robot's own world, with nobody in it but its truck. A robot part that needs the mod's rules adds them itself (`world.use`) |
| `truck` | Its truck, `world.vehicles[0]`, which it drives with `world.send` |
| `terrain` | The ground: `world.ground` under another name |
| `name` | The robot's name |
| `send(m)` | A message to the mod's part on the server, as `net.send` of a page part |

The track part gets a `track`:

| `track` | What it is |
| --- | --- |
| `terrain` | The ground of the track, as `world.ground` is, with its starts in `terrain.zones` |
| `over()` | Is the time up? Ask it between two pieces of work, and return what was found by then |

**What a lab file keeps for a mod.** A lab file may have a field `mods`, `{ <mod id>: { ... } }`: plain data, up to 4,000 characters
of JSON for each of up to 8 mods. The simulator makes nothing of it and keeps it over a save in the editor. A mod finds its own in
`lab.mods?.<id>`, where `lab` is what the page part, the rules and `room.lab()` have.

**What the server finds out about a track.** When a player sends a track in for the library, the game server runs the `track.js` of the mods it
offers on it, and what each returns is in `lab.mods.<id>` for everyone who loads the track from then on. For Challenges that is the
result to beat for gold on each lane. It takes from a few seconds to some minutes, so it is done in a process of its own that gives way to the games, one track
after another. After 300 seconds of computing `over()` says so. What a maker writes into the file for such a mod is dropped. Each version of a
track is measured once, and again when a file changes that decides how the trucks drive (`DRIVING` in `server/measure.mjs`) or one of the mod's.
Tracks that were in the library before are measured too. When it fails, the track is there without it, and the server's log says why.

**What a mod keeps on the server.** `room.store` keeps plain data by the mod, the track and a `key`, in `low-range.db`. With a `driver` it is that player's, and without one
the track's as a whole:

- `store.get(key, driver)` returns it, or `null`.
- `store.set(key, value, driver)` keeps it, and returns false when it did not.
- `store.all(key)` lists what the players have under that key, as `{ account, value }`.
- `store.drop(key, account)` takes one of those away, or the track's own without `account`.

A value may have 1,000 characters as JSON, a key 80; there is room for 500 entries under one key, and 5,000 of one mod on one track (`KEEP` in `server/store.mjs`). Nothing is kept of a
player whose `account` is `''`. A player who takes their yes back, or deletes the account, takes along what every mod kept of them, and a track that is deleted takes what was kept on it. When
the database does not answer, the calls return what they return for nothing, and the mod goes on. A mod that
keeps something of players says `keeps: 'results'` in `mod.js`, or nobody is asked for a yes. What is kept of players and who can see it has to be on the privacy page (`server/pages.mjs`).

Three rules go with the tables:

1. **The ground is asked, not read.** `probe`, `surfaceAt`, `fluidAt` and `propsNear` (`src/physics/ground.js`) answer
   for everything that is on the ground, and `lanes` says where the timed lanes run. The arrays behind them are the
   simulator's own: what is put on the ground later may not be in them.
2. **A mod's `.js` files are published.** The game server and `make site` hand them to whoever asks, all but
   `server.js`, `robot.js` and `track.js`; a file that ends in `.mjs` is held back too (`server/files.mjs`, `tools/site.mjs`). What
   only the server may read goes into `server.js`, or into a `.mjs` beside it.
3. **The rules of two mods do not see each other's commands.** The first that answers a command ends the round
   (`_mods` in `src/world.js`): the mods after it in the address are not asked about that command at all, and nobody is
   asked about the one that was put in its place. `world.log` and `world.said` are the world's own: the page shows the
   driver the second, and in an online game it tells the server what the first holds (`src/predict.js`).

**Rules on the game server.** A game with mods has their rules on the world of every driver, in the worker that drives
the game (`server/game.mjs`). Each of those worlds holds one truck, so to the rules it is truck 0. Three things follow:

- **What the rules turn down is turned down for good.** A page predicts with the same rules, so the driver sees the same
  at once. A page that leaves them out changes nothing on the server.
- **A note costs little, and may not cost much.** It may be 2,000 characters as JSON, and one truck may bring 32 in one
  tick of the game, 16 ms. Rules that note more, or something that is no plain data, are taken off the game.
- **Rules that throw end for that game alone.** They come off every truck in it, the mod's server part ends for it, the
  pages in it are told, and the terminal says which file to correct. The other games go on, and so do the trucks.

A game without mods has no rules on its trucks, and pays nothing for this.

What the rules cost is measured with `make load MODS=challenges`, against a game server of your own. On 2027-01-01, on a
laptop with eight cores, one worker with 32 robot drivers was 38 to 41 % busy and 9 to 11 ms late, with the rules of
Challenges on every truck and without them alike; a worker may be 60 ms late. Timed by itself, a game of eight trucks on
timed runs takes about 1 % longer to compute with those rules. So a worker takes as many drivers as before
(`DRIVERS_PER_WORKER`). The same goes for damage (`make load DAMAGE=off` is without): with 32 robots flat out over the steps a worker
was 34 to 44 % busy and 8 to 14 ms late with it and without, and sent each driver 49 kB a second in place of 47. The server lets one address have 24 lines, so more robots than that have to come from two.

A mod that throws an error is switched off, on the page or on the server, wherever it happened. The driver, or the
terminal, is told what to do, and the game goes on. On the server that holds for what a part's functions throw, for the
timers of `room.every`, for the promises they return, and for an error nobody caught whose lines name the mod's folder,
such as one from a timer of the mod's own or from a promise it did not return: the mod is then switched off on all its
tracks. It does not hold for two things. An error nobody caught that names no mod ends the server, once it has said so:
what is broken then is not known. And a part that never gives the thread back, in a loop without end for example, cannot
be stopped from inside the server; it holds up every game until the server is started again without the mod (`MODS`).

Mods cannot change how a truck drives: `make test` drives every lab start with the rules of all mods on, and fails when
one ends differently. They are ordinary code without a sandbox, though, and a server part runs on your computer with
your rights, so add only mods you trust. They are loaded from the project's own folder, never from another address.

## Models

A vehicle can be drawn from a glTF model instead of from the shapes built into the simulator. Put a
`.glb` file in `models/` and name it in the vehicle file:

```js
  base: 'stock',
  model: 'truck',        // models/truck.glb
```

The model is laid out with the truck at rest, in the simulator's own axes (+X left, +Y up, +Z forward,
metres, the sprung centre of gravity at the origin), which are glTF's axes too. The rig finds its parts by
name and pins each to its physics body every frame:

- `body`: everything that moves with the chassis
- `axle_front`, `axle_rear`: each axle housing, with its origin at the axle's centre
- `wheel_0` to `wheel_3`: front left, front right, rear left, rear right, each about its own centre

Links, dampers, springs, prop shafts, steering rods and the brackets they bolt to are still drawn from the physics
points (`src/render/suspension.js`), so the mechanism on screen stays the simulated one. The brackets are for show:
rocks do not touch them. A material named `paint` or `roof` takes the vehicle's colours, and one named
`tail` glows under braking.

The engine, gearbox, exhaust and cab (`src/render/powertrain.js`, `src/render/cab.js`) are part of the body, so a model
brings its own, and they are for show as well. A model may also hold parts that move, as children of `body`, each about
its own origin with +Y along the axis it turns about: `bonnet`, `fan`, `crank_pulley`, `steering_wheel`,
`steering_shaft`, `steering_stub`, `gear_lever`, `transfer_lever`, `hand_lever`, `brake_pedal` and `throttle_pedal`. Two
empties, `dials_main` and `dials_centre`, say where the dials go. A model without them keeps the instruments on the page.

The driver (`src/render/driver.js`) is not part of the model and does not count towards its budget. It is drawn in any
model that has a `steering_wheel`, and expects the seat, wheel and pedals where the built-in cab has them.

The physics can take the body's contact points from the model too: empties named `hull_*` (where the shell
can touch the ground), `perimeter_*` (bumper-height points: how far the body reaches against tree trunks) and `float_*` (the columns
that carry the body when wading), in the order of their names. The bench reads the same file, so the page
and the tests drive the same points. A model whose axles or wheels do not sit where the vehicle has them is
refused with a message that says which part is where.

```sh
make models             # list the models, with size and triangles, against the budget (3 MB, 60,000 triangles)
make built-in-models    # write models/truck.glb and models/post.glb afresh from the shapes the simulator draws
```

`models/truck.glb` is the stock truck written out as a model, and the vehicle "Low Range, from a model"
uses it: it looks like the built-in truck and its config is the same to the last digit. Start from that file
to see what a model must hold. If a model fails to load in the page, the truck is drawn from the built-in
shapes and the start card says why.

What is planted on the ground is a list as well, `src/props.js`: conifers and broadleaves drawn from built-in
shapes, a post drawn from `models/post.glb`, and a bush, which the truck drives through. Each kind says how large planting makes it and how much of
its height stops the truck. The Objects tool of the editor offers every kind in the list, and saved terrains
name the kinds by id.

Rocks, slabs, logs, stumps and roots are in the same list, but they lie on the ground and are ground to the truck: it
drives over them, and grounds on them. Each kind is a recipe in `src/lying.js`, baked once into a fine grid of heights,
a stamp. Where such a thing lies, `probe` answers the higher of the ground and the stamp, and `surfaceAt` what it is made of, so
the tyres, the axle housings, the belly and the camera meet it with no code of their own. A thing takes its height and its
tilt from the ground under it, and rides along when that is changed.

No two rocks are alike. There are 24 shapes of rock, from six recipes that take turns (a block, a wedge, a boulder, a ridge, one that has split
and one with a step), and 12 of slab from four. On top of that each one is narrower across than it is long, by up to 40 %. Both go by the turn it was put down with, so
the file holds nothing more than place, size and turn. The kinds from before stay in the list marked `old`, for another shape is another ground
to drive on: tracks that have them drive as they did, and the editor puts down only the new ones.

Nor are two logs. A log has one of 12 cross-sections, from four recipes (round, flattened, split, hollowed by rot), and a line: how thick it is and how far
off to a side at nine points along it, straight in between. The line gives it a thick end and a thin one, a foot where the roots began, dents and a bend, and
its ends are sawn off or broken; how much it tapers and bends goes by its turn. Its size is its length and its thickness where it is thickest. A stump is one of 12: cut level,
slanting or in two steps, or broken off, with three to seven roots.

What lies on the ground is drawn in a material of its own (`src/render/grain.js`): grain, cracks and bumps from a texture that is reckoned before it is
first needed, laid on from three sides and measured in metres. Which stone a rock is of goes by the country within ten metres, so a rock on a trail
is like those beside it: grey granite on grass and in the woods, slate or sandstone on rock and gravel, sandstone on dry soil, slate in mud.
Logs, stumps and roots are of what grows around them, spruce, oak or birch, and some are old and grey without their bark; their cut ends have rings. On
Realistic moss grows on all of it in the woods and lichen in the open, soil lies at its foot, and it is dark and wet where a pool reaches it.
Light graphics take one look into the pictures a pixel in place of up to four. Only the light and the colour
change, never the shape. To add a stone or a wood, add a row to `STONES` or `WOODS`, and a picture to `PAINT` and `SETS` if it needs one. The mesh of
a log is straight, and the graphics card bends it, by the same text that the tests hold against the ground query (`BEND`).

The generated world has them on its trails, every 45 to
110 m, small enough for the stock truck in low range, and larger ones beside them (`_strew` in `src/terrain.js`). Their sizes are held to what each kind allows, so
that no face is steeper than 76°. They are drawn from the same stamps (`src/render/lying.js`), triangle for triangle near the
eye, so the tyres sit on what you see, and at every level of Nature, since they are solid. To place one from code: `layThing` in `src/terrainEdit.js`.

The model loader is three.js's own (`vendor/addons/`). It asks for `three` by name, so `index.html` carries
an import map that points that name at `vendor/three.module.js`.

## Terrain editor

Press `L` while driving, or **Edit terrain** at the foot of the start card, or open <http://127.0.0.1:8377/#edit>. The
truck is parked and a free camera takes over. You work on the live ground, so **Drive here** (or `Enter`)
drops the truck at the spot you are looking at, with no reload.

| Tool | Key | What it does |
| --- | --- | --- |
| Raise, Lower | `1`, `2` | Lift or dig while the button is held. `Shift` swaps the two. Ground below 0 m fills with water; for water higher up there is the Water tool. |
| Smooth | `3` | Rounds off edges and bumps |
| Flatten | `4` | Levels the ground to the height where the stroke starts; "Keep the level" reuses it for the next strokes |
| Ramp | `5` | Drag from the foot to the top: an evenly graded strip as wide as the brush. The readout shows length, rise and gradient. |
| Roughen | `6` | Lumps and hollows of a chosen size: rocks at 1 m, swells at 10 m |
| Surface | `7` | Paints grass, dirt, gravel, rock, mud, sand or asphalt; grip and sinkage follow. `Shift`-click picks up a surface. |
| Objects | `8` | Conifers, broadleaves or a mix, posts and bushes: drag to plant. Trunks and posts are solid. Rocks, slabs, logs, stumps and roots, which the truck drives over: **One at a time** puts one down with a click, of exactly the size and height set, and a drag turns it; a log follows the drag and is as long as it. **Scatter** strews them under the brush, from a third of that size up to all of it. `Shift` clears. They ride along when the ground under them is graded. |
| Mud pit | `9` | Digs a round basin of deep mud; `Shift`-click drains one |
| Block | `0` | Drag along it: a level-topped block as wide as the brush, at a set height (10 cm to 1.5 m) above where the drag starts, with faces as steep as the grid allows. `Shift` digs a trench. |
| Ruts | `-` | Drag along a road: a pair of wheel ruts follows the pointer, as worn as the Wear slider says and as deep as each surface makes them. Start on a road to carry it on or branch off it; let go on a road to join it. `Shift` fills ruts in under the brush. **Muddy** lays them with mud inside; **Mud only** puts mud into ruts that are already there, and with `Shift` drains it. |
| Water | `=` | **Fill**: set the ring round a pit and click, and the pit is full, up to the ring or to its brim if that is lower; a drag fills every hollow whose lowest point the brush passes to its brim, which is how a rutted road gets its puddles. **Depth** starts at *Full*; for less water set it to the most centimetres you want over the lowest point. **Pool**: a click digs a basin with a level rim and fills it, so that the water reaches the ring, with mud on its bottom if **Mud under it** says so; **Depth** is in the middle. `Shift`-click drains a pool. |

**Ruts** are part of the surface, not a shape dug by hand: every ground point holds its surface type and how
worn it is, and sits that share of the surface's rut depth below the ground. So one road is deep in mud,
shallow on gravel and absent on rock:

| Surface | Fully worn rut | In the rut |
| --- | --- | --- |
| Grass | 12 cm | Worn through to bare soil: more grip, rolls easier |
| Dirt | 16 cm | Packed hard: rolls easier |
| Gravel | 8 cm | Loose stones swept aside: more grip, rolls easier |
| Rock | none | Rock does not rut |
| Mud | 30 cm | Churned to slop: less grip, more drag, and deeper than the axles clear |
| Sand | 18 cm | Packed by the wheels before: rolls easier |
| Asphalt | 4 cm | Shallow polished troughs: slightly less grip |

Painting another surface over a road changes its ruts to match, and painting the first one back restores
them. The grading tools (Raise, Lower, Smooth, Flatten, Ramp, Block, Roughen) work on the ground under the
ruts, so a road keeps its ruts when the ground under it is reshaped; only `Shift` with the Ruts tool, or a
mud pit or a pool dug through the road, removes them. A rut means something only as a line, so ruts are always laid
along a path, and the centre lines of the roads are kept (they show on the map): that is what lets a road be
carried on from where it stops without a seam. The two trails of the generated world carry ruts too. The
numbers are the `rut` row of each surface in `src/surfaces.js`.

**Mud in the ruts** is a choice of the Ruts tool, with two sliders. **Mud depth** and **Slipperiness** set the
average; both change from patch to patch along the road, and the left rut is not the same as the right one.
Hollows gather more and wetter mud, slopes shed it. Where the mud is deeper than the rut, the ground is dug out
under it, so a full rut looks the same whether it is 15 or 30 cm deep. The pointer's readout and, when driving,
the dash give the depth.

- **Slippery** mud is thin and shiny. It hardly holds the truck back, but the wheels spin.
- **Sticky** mud is stiff and dull. It grips better, and drags on every wheel that is in it.
- **Deep** mud drags more of either kind, and the holes under it can set the axles down on the crown between the
  ruts. For the stock truck that starts at about 20 cm of rut and hole together; bigger tyres help.

The mud rides along when the ground under the road is reshaped. It goes when it is drained, when the ruts are filled
in, or when the road is painted with rock. Driving does not wear the ruts deeper or push the mud about. The grip and
drag of this mud are estimates, in the `rut` row of the mud in `src/surfaces.js`; how a ground point holds it is in
`src/rutMud.js`. Terrain and lab files with mud in their ruts say version 3, so an older copy of the simulator asks to be
updated instead of showing dry holes.

| Mouse and keys | Action |
| --- | --- |
| Drag | Use the tool |
| Right-drag or `Alt`-drag | Look round |
| `Space`-drag or middle button | Slide the view |
| Scroll | Zoom towards the pointer |
| `W` `A` `S` `D`, `Q` `E` | Move and turn the view (`Shift`: faster) |
| `[` `]` | Brush size |
| `C`, `V` | Contour lines (1 m and 5 m); mark ground steeper than 25° amber and steeper than 40° red |
| `Ctrl`/`⌘` `Z`, with `Shift` | Undo, redo. Reset and Import can be undone too. |
| `Enter` | Drive here |
| `L` or `Esc` | Back to the truck where it stood |

**On a touch screen** the same editor works with the fingers:

| Fingers | Action |
| --- | --- |
| One finger | Use the tool: drag, or tap for what is a click with the mouse |
| Two fingers | Slide the view, pinch to zoom, twist to turn |
| **Look round**, then one finger | Turn and tilt the view, until the button is tapped again |
| **Dig**, **Drain**, **Clear** and so on | The opposite of the tool in hand, which is `Shift` on the keyboard. It stays on until it is tapped again or another tool is picked. |
| **Undo**, **Redo** | Under the right thumb |

The tool begins a moment after a finger rests or moves, and what it did in the first half second is taken back when a second finger lands. So
putting two fingers down leaves the ground alone. While no finger is on the ground, the ring shows where one last worked, or the
middle of the view, so that the sliders still show what they do. The name of the tool at the top left folds the tools away, and **File** has
Export, Import and Reset. A phone has to be held sideways, as for driving, and has no map in the corner.

The map in the corner shows the whole world; click it to move the view.

**Saving.** Edits are saved in the browser (IndexedDB) a moment after each stroke and loaded the next time the
simulator starts. They belong to the address the page is served from, so `127.0.0.1:8377` and another port or
host each keep their own. **Export** writes a `.lrt` file you can keep or move; **Import** reads it back;
**Reset** returns to the generated world. (Hosted as a Claude artifact, Export goes through the platform's
save prompt and writes the same data as a `.json` file; Import reads both.)

A saved terrain is not a copy of the world but the difference from the generated one: the 64 × 64 vertex
tiles that changed (height difference and surface, ruts and the mud in them included), plus the trees, mud pits, pools and roads if those were touched,
and which of the roads are the pieces of one that a hole cut in two
(`src/terrainEdit.js`). If the world generator in `src/terrain.js` is changed later, old edits are laid over
the new ground and the simulator says so. Pools and mud pits of a terrain from before the trails had water are laid beside those of the trails.

**Puddles and pools on the trails.** The two trails of the generated world have water standing on them (`_puddles` in `src/terrain.js`): puddles 5 to 15 cm deep
where a trail sags and here and there where it is near level, and four pools, 20 to 40 cm of water over 15 to 30 cm of mud, with thin mud in the
ruts on either side. The stock truck gets through each of those in any drive mode, without low range or locked differentials, and beside each is a way round. None is on the proving ground,
the asphalt strip or within 45 m of the river. They take 18 of the 255 pools a ground can hold, are the same every time, and can be drained and changed in the editor like
your own.

**Water** stands at 0 m in the whole world: ground dug below that fills by itself. Puddles and pools stand at any height besides.
A pool is a point and a level, and its water finds its own way from there (`src/pools.js`): over all ground that is joined to the
point and lies lower than the level, or, where that would run off, up to a centimetre below its lowest rim. So water cannot hang on
a slope or spread over an open plain, and one pool covers 2,500 m² at most. It is worked out again whenever the ground changes: cut
the rim and the water is gone, undo that and it is back. The truck wades in a pool as it does at 0 m. Where a mud pit lies under one,
the wheels feel the mud alone. Nothing grows in a pool, and ducks and trout keep to the water at 0 m. Terrain and lab files with pools
say version 4, so an older copy of the simulator asks to be updated instead of showing dry hollows.

They are made with the editor's **Water** tool (`src/poolEdit.js`), whose readout says what came of a click and why the water stands where it does: "Water 38 cm deep over 77 m². It is full up to the ring. For more,
make the radius wider.", or why no water holds there and what to do. A hollow counts when it can hold a centimetre of water under a centimetre of brim.
A click fills the one that the pointer is in, under its brim, or else one further down the slope that has its lowest point in the ring; so
a click on the dry side of a pit fills the pit. If neither holds water, it fills the deepest hollow of 3 cm or more that has its lowest point in the ring, so
the pointer may also be beside the pit; on level ground with none in the ring it fills nothing. Where the ring cuts through a pit, the water rises until
its edge meets the ring at the lowest place there, so on a steeper side, or behind a sill, its edge stays inside; with the lowest point of the pit
outside the ring there is none, and the readout says to widen the radius. It says so too when only a dip in the floor of a larger pit was filled. A click on water raises it to the ring, but one with a narrower ring leaves it as it is: only a Depth in
centimetres lowers it, counted from the water's own lowest point. A drag never lowers any. The water of a dug pool stands a centimetre under its rim, and its
edge is on the ring, give or take a grid cell. Where there is mud, in a pit or in ruts, depth counts
from the top of the mud, in Fill as in Pool. Mud in a rut keeps no water back: where a rut leads out of a hollow, the water stands no higher than the
bottom of the rut. While you work on the ground the water stays where it was, and is worked out again when you let go; if a pool has run
out, sunk or been built over by then, a message says so. Raise the ground in the middle of a pool and the water stays round the hump. A pool that ran
out keeps its place and fills again as soon as its rim is back. Nothing on the ground shows it meanwhile, so with the Water tool in hand a second ring marks the nearest one,
and `Shift`-click there takes it out. A ground holds 255 pools, dry ones included.

The water of a pool is murky: from 5 cm down nothing under it is seen, no rut, no hole and no rock, and only what is higher comes out of
it, such as mud in a rut. So the picture shows where the water is, and the dash how deep: under each wheel it names the depth, "water 12 cm", down to the
ground there, holes included. In a mud pit under a pool it is "mud 67 cm",
from the water down to the ground under the mud. (On a phone and from the driver's seat, where that
panel is not shown, nothing tells the depth.) The river and the lake stay clear. The editor's map shows pools too, and the
readout tells the depth under the pointer. The water is drawn from the same triangles as the ground (`src/render/pools.js`), so its edge is where the
wheels find it; 20 puddles in view are 16 more draw calls and some 5,000 more triangles, with light graphics as well.

The obstacle names and jump points (`1` … `0`) are fixed in `src/terrain.js`.

## How the physics works

Everything in `src/physics/` is plain JavaScript with no dependency on the renderer, stepped at 1000 Hz.

- **Three rigid bodies.** The chassis and each solid axle are full 6-DOF bodies (`body.js`).
- **Link suspension.** Each axle hangs on a three-link and a Panhard rod, modelled as stiff spring-dampers
  (the rubber bushings), plus two coil-over struts with digressive two-way damping, progressive bump stops and
  a droop limit. Roll centre, anti-squat, axle wrap, roll steer and articulation follow from the geometry.
- **Tyres.** A fan of 87 probes per tyre finds the envelope of the ground, which gives load, contact normal
  and contact point over ledges and rocks. Grip is a transient brush model: tread deflection is a state fed by
  slip velocity and washed out as the wheel rolls. That gives true static friction at rest, the usual slip
  curve at speed, combined slip, load sensitivity and a friction that fades with sliding speed. Seven surfaces
  have their own stiffness, grip and rolling resistance; mud and water add drag and buoyancy. Ruts are real
  troughs in the ground, so their walls steer the tyres and the crown between them can ground the axles; the
  worn surface in a rut also has its own grip and rolling resistance. Mud in a rut lies over the ground that
  carries the wheel: how thin it is decides how much it drags and how far it cuts the grip, fully from 3 cm deep.
- **Driveline** (`drivetrain.js`). V8 torque curve with idle control and rev limiter, torque converter
  with lock-up clutch, five-speed automatic with manual mode, part-time transfer case with low range, open
  differentials with lockers, and brakes with ABS. Rigid couplings and friction elements are velocity
  constraints solved with projected Gauss-Seidel, so a locked differential is exactly locked and a brake can
  hold a wheel but never reverse it.
- **Torque reactions.** Drive and brake torque react on the axle housings, and prop-shaft torque twists
  axle against chassis, so the body leans and a rear wheel unloads under power as on a real live axle.
- **Contacts.** The body shell, axle housings and tyre sidewalls touch the ground through penalty contacts
  with bristle friction, so the truck can high-centre, slide on its sills and come to rest on its side. They touch
  it at points: along the axle housings one every 10 to 14 cm, so a narrow rock between the wheels is felt too.
- **Wheel arches.** Past its bump stops an axle is stopped by the tyres meeting their arches. The links and springs
  alone would also hold an axle that has gone up round them, through the frame, and the wheels would stay inside the body.
  How far a wheel may come up (`archRoom`) follows from the arch, the tyre and the lift.
- **Trees and posts** are solid all along the truck, seen from above: the body as far as its `perimeter` points reach,
  and each wheel as a box of its own. Only what is higher than a trunk passes over it. What a body on its side meets, its points meet.

The terrain (`src/terrain.js`) is a seeded 2049 × 2049 heightfield on a 0.5 m grid. The physics samples the
exact triangles the renderer draws at the closest level of detail.

All tuning values of the stock truck are in its spec in `src/physics/config.js`, in SI units; other vehicles
change some of them (see Vehicles above).

**The step is a list of parts** (`src/physics/components.js`). Each part adds its forces to the bodies, then
the vehicle moves the bodies on: recovery, damage, steering, each axle with its links and springs, the tyres, the body's
contacts, tree trunks, air, wading, the brakes, the driveline. Which wheels steer, which carry the handbrake
and how the brake force is split come from the vehicle's config. A winch, a trailer hitch or another kind of
suspension is a new part, not an edit to the step:

```js
class Drag {                                    // a dead weight on a rope
  constructor(v) { this.v = v; }
  apply(dt) { const c = this.v.chassis; c.addForceAt(-800 * c.r02, 0, -800 * c.r22, c.px, c.py, c.pz); }
}
vehicle.addPart(new Drag(vehicle));
```

A part may have `after(dt)`, run once the bodies have moved, and a `state` array that travels with
`vehicle.getState()`. Parts run a thousand times a second, so they must not make objects or arrays.

**Damage** (`src/physics/damage.js`) is the second part of the step, and off unless `world.damage` is set to `true`. Eleven
parts of a truck then wear, each from 0 to 1, by the share of a load above a limit, for as long as that lasts. The limits are in
`src/tuning.js` and come with the world (`new World(ground, { ...ENV, tuning })`), which keeps them for as long as it lasts; what a
server may change of them is under Damage, above. Driving the labs as their starts say stays below the built-in ones. At 1 a part is
broken, and the world tells it as an event (`'broke'`):

| Part | What wears it | What it does |
| --- | --- | --- |
| Wheel, four | The ground or a tree against it | Broken, it comes off. Its hub drags over the ground, and an open differential spins it |
| Spring, four | Its bump stop hit flat, or its tyre in the arch | Broken, a third of it is left, and hardly any damping: that corner sags. An axle torn off its links breaks both of its springs |
| Steering | A front wheel pushed across or back | It pulls to the side that was hit. Broken, the left front wheel goes where it rolls |
| Engine | The nose against anything | It loses power from half on. Broken, it stops |
| Body | The body against anything, but for what its frame bears from below | It has dents, at twelve places |

`recover` repairs everything, and holds the truck for 1 to 5 seconds (unless set otherwise), by how worn its worst part was (see Recovery, below). A start, or
being put somewhere, gives a whole truck at once. What is worn is part of `vehicle.getState()` while damage is on.
What the page makes of it is under Damage, above. The dents are drawn by `src/render/dents.js`: with the first one the truck gets a copy of its
shapes with enough corners to bend, and after a repair it has the old ones back. What the truck touches is the same with and without.

**Recovery** (`src/physics/recovery.js`) is the first part of the step. `vehicle.recover()` asks `place(v)` where the truck can stand: for a place it works out
from the ground under the four wheels, the axles and the body how the truck would lean there and how high it would have to be, and how bad that is, with 0 for
good. Too steep, too twisted, held up by a rock under the floor, a tree in the way, or a wheel on the edge of something it would slip off all count. It looks where
the truck is and then further out, to 3 m; where nothing is good it takes the least bad. That takes a millisecond or a few, outside the step. The truck is put
there just above the ground, and `vehicle.recovery.wait` has the seconds for which the part then holds it: it sinks slowly onto its springs, the pedals do nothing,
and nothing wears it. Asked for again meanwhile, `recover` is turned down (`'recovering'`) and does not count. The seconds are part of `vehicle.getState()`.
`vehicle.reset(x, z, heading)`, which a start uses, looks at nothing but the ground under the middle of the truck.

**The tyre model is a part of its own** (`src/physics/tyres.js`), named by `tire.model` in the spec. The step
finds the contact and the model turns slip into grip, so two models can be driven over the same bench.
`brush` is the transient model the truck was tuned on; `slip` is a steady-state one for comparison, which
drives the same at speed but cannot hold a parked truck on a slope. Try it with a vehicle file that sets
`overrides: { tire: { model: 'slip' } }` and `make bench CAR=<its id>`.

**The ground is a contract** (`src/physics/ground.js`): anything that answers `probe`, `surfaceAt`, `fluidAt`
and `propsNear` can be driven on. Every answer goes into the caller's own array and the ground keeps nothing
between calls, so one ground can serve many vehicles. What lies on it, such as a rock, is part of the answer; `bare` on the
terrain gives the ground without it. The ground has its own list,
`src/surfaces.js`: one entry per surface (grip, rolling resistance, ruts, colours, dust) and per fluid (water,
mud). To add a surface, add an entry at the end of that list; the physics, the editor, the dash and the drawing
all read it. Saved labs and terrains name their surfaces by id, so the list can change without breaking them.

## World, commands and state

The page does not drive the truck directly. `src/world.js` holds the ground, the list of vehicles, the rules
(timed runs, recoveries, the edge of the map) and the fixed-step clock, and it runs under Node as well as in
the browser. Everything a driver does reaches it as a command, plain data such as
`{ type: 'transfer', value: '4L' }` (the full list is in `src/commands.js`), and takes effect at a step
boundary. The keyboard, the gamepad and the bench driver all send commands, so a run is described by its
ground, its vehicles and its list of commands: set `world.log = []` to record one, and send the list to a new
world to play it back.

`vehicle.getState()` gives the whole truck as a flat list of numbers and `vehicle.setState(s)` takes one back,
exactly. In the browser console, `window.lowRange` holds the world, the truck and the terrain:

```js
lowRange.world.send({ type: 'lock', axle: 'rear', value: true })
const s = lowRange.vehicle.getState()      // ... drive on, then:
lowRange.vehicle.setState(s)               // back to that moment
```

## Tests

```sh
make test-changed            # while working: the tests that your changes concern
make test ONLY=editor,labs   # some, by category or by name
make test                    # all of them, about ten minutes: the final pass before merging (or: npm test)
make test-list               # the categories, their tests and how long each takes
```

While working, run `make test-changed` after each step, and `make test` once at the end, when the work is ready to
merge. GitHub runs all of them on every pull request.

| Category | Tests | About |
|---|---|---|
| `driving` | physics, damage, recovery, commands, baseline | 3 min 5 s |
| `truck` | vehicles, upgrades, suspension, powertrain, loose, driver, models | 45 s |
| `ground` | world, editor, fingers, props, nature, graphics | 45 s |
| `labs` | labs, trail, kinds, trials | 3 min 10 s |
| `page` | trailForm, touch, startCard | 15 s |
| `online` | together, online | 15 s |
| `server` | server, activity, report, dashboard | 2 min 25 s |
| `mods` | mods, and modsOwn: the tests that the mods bring | 1 min 50 s |
| `tools` | tests: the list of tests itself | 9 s |

`ONLY` takes categories and tests, mixed as you like. Where both have the same name it is the category;
`ONLY=server.test.mjs` is the test alone. Tests run one after another, since several are sensitive to time. When one fails the others still
run, and the end names those that failed, with the command that runs just them again. `DRY=1` with `make test` or `make test-changed` only says what would run.
Write `ONLY`, `DRY` and `BASE` after `make`: set in the environment they do not count, so that `make test` alone is always the whole suite.

`make test-changed` looks at what changed since the branch left `origin/master` (or `master`, where there is no such), committed or not, and
at new, deleted and renamed files too; `BASE=HEAD~1` compares with another commit. It picks the tests that load a changed file or read it as text, and those that stand for the
area it belongs to, and says for each why. Whatever alters how a truck drives runs baseline. A file it knows nothing of runs everything; `landing/`
or `infra/` runs nothing. A pick can miss something, so it does not replace the final pass.

The tests, their categories and the rules for which files each stands for are in `test/list.mjs`, and nowhere else. A new
test is a file `test/<name>.test.mjs` and a line in `TESTS` there; a new folder needs a line in `RULES`. `test/tests.test.mjs` fails until they have one.

What each file checks:

`test/physics.test.mjs` checks the vehicle on analytic ground (settling, holding slopes, acceleration, braking,
cornering, differential locks, landings), the ground contract, the layout read from the config, a part added
to the step, and the two tyre models against each other. `test/damage.test.mjs` checks what hits wear a truck and by how much, that the
labs do not, what each broken part does, the repair, and that the numbers of `src/tuning.js` do what they say. `test/recovery.test.mjs` recovers trucks at 300 places on and beside
the lanes of the roughest tracks, where none may be worn or fall over, and with one thing at a time in the way. `test/loose.test.mjs` checks what is seen of it: that a wheel which came off rolls and comes to rest, how worn and
lost parts are drawn, that a dent pushes in what is near it and no more and a repair takes it out again, and what the dash says. `test/world.test.mjs` generates the real world, drives every obstacle,
follows both trails from end to end, there and back, and checks the puddles and pools on them: that they are the same every time, hold water, stand where they may, and that the stock truck gets through each pool and round it.
`test/editor.test.mjs` checks every brush, ruts and roads, pools and the Water tool, the map, undo and redo, the saved record and its file format,
and drives the truck up a ramp made with the Ramp tool. `test/labs.test.mjs` checks the lab file format, the
Block tool, surface ids in files, how ruts steer the truck, how high the water of a pool stands, what it does to the truck and what the dash says of it, that
the lanes of Puddles and pools teach what their tips say, on the middle and beside it, the timed lanes, straight ones and one that follows a road in a serpentine (`test/serpentine.mjs`), the labs folder tools and the dev server.
`test/trail.test.mjs` checks the trail maps: that a recipe always gives the same ground, that no trail is too steep, bends too
sharply, leans or has a tree in the way, that every ground goes with every country and both look as the tables say, that mud
lies only in ruts, pits and hollows, that the road shows in the snow, that a saved map stays as it is when the generator
changes, and that the stock truck gets to the finish, through mud as well.
`test/kinds.test.mjs` checks the other kinds of track: that each is as long, as steep and as tight as the form says, that what lies on it is what
its level has, that the stock truck gets through a rock crawl at every level but Rough, which it only has to survive, that a circuit meets itself without a step or a kink
and keeps clear of itself, that the stock truck drives a lap of one on every ground and a race of three laps to its end, that a figure of eight crosses itself once, level and in the open, and that a truck in the crossing is found on the pass it is driving, that a hill climb is steep all the way and not steeper
than its kind allows, and that the stock truck gets up one and comes down it.
`test/trials.test.mjs` checks the trials course: that it has as many sections as the form says, each with a start, a finish and a lane on its own road, as long as
its tip says, that they keep apart and go up and down by turns, that a clear and level path leads from each finish to the next start, that the same recipe gives the same
ground, and that the stock truck clears every section with nothing on it, with some and with many.
`test/trailForm.test.mjs` checks the rules of the New trail form: its words, that its choices follow the kind of track, the seed, that only the newest choices are made and
shown, that the lab it keeps is the ground it showed, what it says when something is in the way, and that Reset brings the trail back.
`test/vehicles.test.mjs` checks how a vehicle is built from its spec, the vehicle files and their messages,
the drawing fitted to a vehicle, and that every vehicle in `vehicles/` sits level and drives.
`test/upgrades.test.mjs` checks the upgrades: what fits, that each one changes the driving the way it should, and
that a vehicle without any is left as it was.
`test/suspension.test.mjs` checks that nothing under the truck hangs in the air: on every upgrade and both
wheelbases, each bracket leads to the frame or an axle, and both ends of every moving part sit in a mount at full
bump, droop, twist and steering lock.
`test/powertrain.test.mjs` checks the engine, gearbox, exhaust and steering on both wheelbases: every part is fixed to the
frame through others, no axle, link, shaft or tyre touches any of it on any upgrade, and the steering is one line from the
steering wheel to the box.
`test/driver.test.mjs` checks the driver on both wheelbases: the hands stay on the rim from lock to lock and the foot on the
pressed pedal, the hand reaches each lever before it moves, no limb is stretched, and nobody sits in the steering
wheel, the door or the roof, leaning or not.
`test/models.test.mjs` checks reading and writing `.glb` files, what a model must hold to fit a vehicle, and the
stock truck's model loaded by the three.js loader and moved by the rig, against the built-in drawing.
`test/nature.test.mjs` checks the undergrowth and the animals: that each is where it belongs, that the animals get out of a
truck's way, that a bush leaves the driving alone, and that every shape is sound.
`test/graphics.test.mjs` checks which graphics level is drawn when, what counts as slow, and which effects go with it; of motion blur that the truck stands still in the picture and the ground does not, that a rolling
tyre goes with the ground where it touches it, and that the streaks are as long at any frame rate; and the water of pools as it is drawn: that
its edge is where the ground meets its level, or the mud in a rut, near and far, that it is drawn anew when it changes, and that the camera stays over it. It also checks the ground's relief and shade, the shadows far off, the haze, the dust and the rings, and that
each change to a shader still finds its place in three.js. Tyre marks and dirt are in `test/vehicles.test.mjs`.
`test/fingers.test.mjs` checks the terrain editor under the fingers: that two of them move the view and leave the ground alone, what a tap, a drag and the
button for the opposite do to the ground, and that no hint speaks of a key or a click.
`test/touch.test.mjs` checks the touch controls: how far a finger steers and presses, how keys, gamepad and fingers add up, and the
buttons of game mods, down to a horn that another driver hears, and that none of the controls lies over another.
`test/props.test.mjs` checks the kinds of trees and posts, their ids in files, and what stops the truck; and of what lies on
the ground its shapes, that the ground query goes over them without a jump, and how the truck gets over logs and rocks.
`test/together.test.mjs` checks driving together: the WebSocket, who is told what, how worn a truck is among it, a truck drawn from another's
poses, also when it is put somewhere else and when its sender's clock loses time or drifts, the ground's fingerprint, and two
pages' worth of it through a real server.
`test/online.test.mjs` checks online games without a network: the messages, trucks that push each other, a game as the server
runs it, a page that drives ahead of it over a slow line, that page and server agree on what broke, that the server's correction of that page breaks no egg in
Challenges, and that a truck near the page's own rides the ground where it is drawn, over rocks, ruts, a log and a ledge, down
a hill, against a bank and through the air.
`test/server.test.mjs` checks the game server through its door: files, games and which mods it offers them, damage in a game and who is told of it, players' tracks from saving to the library,
how large they may be, what is measured of them for the mods, what mods keep of players who agreed, signing in, the operator's tool, what goes on record and who is recognised, what the privacy page promises, and closing down.
`test/activity.test.mjs` checks the record of activity: writing, asking, summing up, throwing away and erasing, two servers on one
file, and that whatever happens to it the server goes on.
`test/report.test.mjs` checks what the page tells the server about itself and about driving alone, that nothing is told twice or
lost, and what the server makes of reports that cannot be true.
`test/dashboard.test.mjs` checks the dashboard: who may in, what is handed out, its questions, its words, and the map.
These five need Node.js 24.
`test/mods.test.mjs` checks the game mods: their descriptions, what their rules may do, that one that throws ends alone,
what a page part is handed and that the mods are told when the ground changed, the server's part, that an error of it
that nobody caught switches the mod off and one that names no mod still ends the server, and that none of them
changes how the trucks drive. It also holds what a mod may use in one piece: what each part is handed and the events
the rules are told have exactly the names of `API` in `src/mods.js`, the README has a row for each, and every key the
game answers is one a mod cannot have. `node tools/mods.mjs test` runs the mods' own tests.
`test/startCard.test.mjs` checks the start card: which choices wait to be loaded, the words of the main button and of the
rows, the address a choice is loaded at, when a load goes straight to the wheel and when the card stays up, which tracks
the Track sheet lists for players and which with `make dev`, and, read as text, that the page has every element the card, the
garage, the game mods and the game server's parts reach for.
`test/commands.test.mjs` checks the commands, what a truck refuses when it is not fitted for them, record and
replay, the world's rules, and the bench driver (`src/driver.js`): its law in numbers, that it follows a road round its
hairpins, and that the bench, the gold times and the robots steer by it and hold no law of their own.
`test/baseline.test.mjs` is the safety net for changes that are meant to leave the driving alone: it drives
every lab start to its finish, checks that the same inputs give the same truck twice, that the step leaves no
memory behind, that a saved state restores exactly, and that all of it still matches `test/baseline.json` to
the last bit. After a change that is meant to alter the driving, record the new baseline:

```sh
make baseline        # then look at what changed: git diff test/baseline.json
```

The exact comparison holds on the JavaScript engine the baseline was recorded with; on another one the test
compares outcomes and times instead.
`test/tests.test.mjs` checks the list of tests: that no test and no file of the project is missing from it, what typical changes
pick, how the changes are read from git and what the make targets run (in a small repository it makes for this), and that the runner goes on after a failure and leaves nothing running when it is stopped.

## Layout

```
index.html              page, dashboard markup and styles
src/main.js             the page: loads the ground, wires keys, camera, dash, sound and editor to one truck
src/world.js            the world: ground, vehicles, rules, fixed-step clock (no drawing, runs under Node)
src/commands.js         driver commands as data, and what a truck does with each
src/driver.js           the bench driver, not the one in the cab: steers a truck to a finish, straight or along a road, for the bench, the gold times and the robots in a match (no drawing, runs under Node)
src/input.js            keyboard and gamepad, and the touch controls' axes
src/touch.js            the controls on a touch screen
src/editor/fingers.js   the terrain editor on a touch screen: which finger does what, and the words without keys (runs under Node)
src/fullscreen.js       filling the screen
manifest.webmanifest    name, icon (icons/) and full screen for the game on a phone's home screen
src/surfaces.js         the ground surfaces and fluids, and their ids in files
src/vehicles.js         vehicle files: the format, its checker, building a vehicle from its base and changes
src/upgrades.js         lifts, springs, tyres and other upgrades: the options, what fits, what they do to a spec (runs under Node)
src/startCard.js        the start card: its rows and sheets, which choices wait to be loaded, and the words of the main button (that part runs under Node)
src/workshop.js         the garage, which the Truck row of the start card opens: the vehicles, and the upgrades that are picked for one
src/garage.js           the vehicle list and loading a vehicle in the page
src/together.js         driving together: the messages, poses, the ground's fingerprint (runs under Node)
src/net.js              the page's line to the dev server
src/online.js           online games: the messages between page and game server, the ticks, the snapshots (runs under Node)
src/predict.js          drives this page's truck ahead of the game server and corrects it, and lets the trucks near it ride the ground where they are expected (no drawing, runs under Node)
src/gameLine.js         the page's line to the game server
src/onlineCard.js       the game server's parts of the start card: the games in the Company sheet, players' tracks and one's own in the tabs of the Track sheet, and the questions whether the server may recognise the browser and show one's best results, at the card's foot and in Set-up
src/tally.js            what one truck did, for the record of activity: sums, events, the way it drove (runs under Node)
src/report.js           what the page tells the game server's record: how it runs, and driving alone (loaded only where there is one)
src/mods.js             game mods: what a mod's description holds (runs under Node)
src/modHost.js          game mods in the page: loading them, what they may use, and taking out one that fails
src/model.js            model files (.glb): reading, writing, the rig's part names, the size budget (runs under Node)
src/props.js            what is on the ground: trees, posts, rocks, logs and the like, and their ids in files
src/lying.js            the shapes of rocks, slabs, logs, stumps and roots, and how the ground query meets them
src/habitat.js          what kind of country a spot is: woods, meadow, bank, rock
src/flora.js            the undergrowth: the plants, where they grow, the levels of detail (runs under Node)
src/fauna.js            the animals: where each lives, how fast and how shy it is
src/wildlife.js         what the animals do (no drawing, runs under Node)
src/nature.js           brings those together for the page
src/graphics.js         the graphics levels and effects, and the watch on slow frames (runs under Node)
src/terrain.js          world generation and ground queries
src/rutMud.js           how a ground point holds the mud in a rut
src/pools.js            puddles and pools: how far the water of each spreads, and how high it holds
src/poolEdit.js         the Water tool: which hollows a click or a drag fills, what it says, and the pools after a stroke (runs under Node)
src/terrainEdit.js      brushes, ruts and roads, the record of edits and its file format (no drawing, runs under Node)
src/lab.js              lab tracks: the pad, the lab file, timed runs (no drawing, runs under Node)
src/trail.js            trail maps: a lab grown from a recipe (no drawing, runs under Node)
src/trailForm.js        the New trail form: its choices and words, when the preview is made, what Create keeps (that part runs under Node)
src/lanes.js            the timed lanes of a lab as data: the way from a start to its finish, its length and its width (no drawing, runs under Node)
src/editor/             the terrain editor: camera, tools and panel; undo history; browser storage and files; the lab list
labs/                   the lab tracks, one module each, and their list
vehicles/               the vehicles besides the stock truck, one module each, and their list
mods/                   the game mods, one folder each, and their list
models/                 glTF models (.glb): the stock truck and the post
landing/                a page that presents the project, with screenshots (http://127.0.0.1:8377/landing/ while the server runs)
server/                 the game server: server (its door), config (its settings), api, online (games and connections), worker and
                        game (the driving), check (is a track fit for others?), store (accounts and tracks, in SQLite), signin,
                        limits (how much one address may ask), tuning (tuning.json), files (what is handed out), pages (terms and privacy), admin (the
                        operator's tool), load (robots that measure it); for the record of activity: activity (the main thread's
                        side), activityStore (the file, in a thread of its own), visit (reads what pages tell), meters (measures
                        the server), errors (what goes wrong), dashboard (who may in, and the questions)
server/dashboard/       the dashboard's page: index.html, style.css, app (the shell), kit (elements and words), charts, rows (what
                        its pages share), faults (lists of errors), map, ground (makes the ground for the map, in a thread of its
                        own), and pages/ with now, games, players, tracks, activity and server
deploy/                 what it takes to run the game server in containers on a Linode, and a guide
infra/                  the Linode itself, its firewall and backups, and the balancer in front, with Terraform
Dockerfile              the game server's container image
tools/                  the build of the public site, dev server with its WebSocket and the relay for driving together, a robot driver, labs and vehicles
                        folder upkeep, the starter labs, the models, the bench, the baseline, and the runner of the tests (test), which picks those that a change concerns
test/                   the tests, and their list with the categories and the files each stands for (list)
src/physics/            body, vehicle (bodies, state, the order of the step), components (the parts of the step), damage (what wears and breaks), recovery (back on its wheels), tyres (tyre models),
                        ground (what a ground must answer), drivetrain, config (the stock truck's spec), build (spec to config)
src/render/             sun shafts and motion blur (lens), terrain mesh, what the ground looks like (soil), the water of pools (pools), tyre marks (tracks), dirt on the trucks (dirt), their dents (dents), the ground from above as a small map (groundMap), the drawn truck (truck), its shell (body), engine, gearbox and exhaust (powertrain), dashboard and seats (cab) with
                        the dials (instruments), what moves in them (movers) and who sits there (driver), its frame and running gear (suspension), the garage's preview, the model view and loader, other drivers' trucks, camera rig, wheel effects,
                        sky, trees, particles, what lies on the ground (lying: its meshes; grain: what it is made of), plants (plants: their shapes; leaves: texture and wind; flora: the undergrowth), animals (creatures: their shapes; animals: how they move)
src/tuning.js           the numbers a server may change: how tough the trucks are (server/tuning.mjs reads the file)
src/damagePanel.js      damage on the page: the switch, the indicator and its words
src/loose.js            the wheels that came off: where they roll (no drawing, runs under Node)
src/hud.js, audio.js    instruments and synthesised sound (cross-plane V8 exhaust pulses)
vendor/                 three.js r187 (MIT), and its glTF loader in vendor/addons/
```
