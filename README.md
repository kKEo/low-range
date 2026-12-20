# Low Range

A 3D 4x4 simulator that runs in a web browser. You drive a body-on-frame truck with live axles over a
1 km² world: a proving ground with purpose-built obstacles, a river, trails, hills and boundary mountains.

## Run it

The page uses ES modules, so it needs to be served over HTTP (opening `index.html` from disk will not work):

```sh
make dev             # or: npm start
```

Then open <http://127.0.0.1:8377/>. To use another port: `make dev PORT=8400`. Run `make` to list all tasks. No build step and no install: three.js r187 is vendored in `vendor/`.
The fonts come from Google Fonts; offline, the page falls back to system fonts.

## Controls

| Key | Action |
| --- | --- |
| `W` `S` or `↑` `↓` | Throttle and brake. Hold the brake at a standstill for reverse. |
| `A` `D` or `←` `→` | Steer |
| `Shift` | Gentle pedal, for crawling |
| `Space` | Handbrake |
| `T` | Transfer case: 2H, 4H, 4L (low range needs less than 8 km/h) |
| `F`, `G` | Lock the front, rear differential |
| `B` | Air the tyres down, or back up |
| `M`, then `E` `Q` | Manual gearbox, shift up and down |
| `1` … `9`, `0` | Jump to an obstacle |
| `C` | Camera: chase, bonnet, front axle, rear axle, overhead. Drag to look round, scroll to zoom. |
| `R` | Recover: back on your wheels |
| `K`, `N`, `P`, `H` | ABS, sound, pause, help |
| `L` | Terrain editor |

A gamepad works too: left stick steers, the triggers are the pedals.

## Terrain editor

Press `L` while driving, or **Edit terrain** on the start card, or open <http://127.0.0.1:8377/#edit>. The
truck is parked and a free camera takes over. You work on the live ground, so **Drive here** (or `Enter`)
drops the truck at the spot you are looking at, with no reload.

| Tool | Key | What it does |
| --- | --- | --- |
| Raise, Lower | `1`, `2` | Lift or dig while the button is held. `Shift` swaps the two. Ground below 0 m fills with water. |
| Smooth | `3` | Rounds off edges and bumps |
| Flatten | `4` | Levels the ground to the height where the stroke starts; "Keep the level" reuses it for the next strokes |
| Ramp | `5` | Drag from the foot to the top: an evenly graded strip as wide as the brush. The readout shows length, rise and gradient. |
| Roughen | `6` | Lumps and hollows of a chosen size: rocks at 1 m, swells at 10 m |
| Surface | `7` | Paints grass, dirt, gravel, rock, mud, sand or asphalt; grip and sinkage follow. `Shift`-click picks up a surface. |
| Trees | `8` | Plants conifers, broadleaves or a mix; `Shift` clears. Trunks are solid. |
| Mud pit | `9` | Digs a round basin of deep mud; `Shift`-click drains one |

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

The map in the corner shows the whole world; click it to move the view.

**Saving.** Edits are saved in the browser (IndexedDB) a moment after each stroke and loaded the next time the
simulator starts. They belong to the address the page is served from, so `127.0.0.1:8377` and another port or
host each keep their own. **Export** writes a `.lrt` file you can keep or move; **Import** reads it back;
**Reset** returns to the generated world. (Hosted as a Claude artifact, Export goes through the platform's
save prompt and writes the same data as a `.json` file; Import reads both.)

A saved terrain is not a copy of the world but the difference from the generated one: the 64 × 64 vertex
tiles that changed (height difference and surface), plus the tree list and mud pits if those were touched
(`src/terrainEdit.js`). If the world generator in `src/terrain.js` is changed later, old edits are laid over
the new ground and the simulator says so.

The water level is one plane at 0 m for the whole world, so a pond on high ground means digging down to it.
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
  have their own stiffness, grip and rolling resistance; mud and water add drag and buoyancy.
- **Driveline** (`drivetrain.js`). V8 torque curve with idle control and rev limiter, torque converter
  with lock-up clutch, five-speed automatic with manual mode, part-time transfer case with low range, open
  differentials with lockers, and brakes with ABS. Rigid couplings and friction elements are velocity
  constraints solved with projected Gauss-Seidel, so a locked differential is exactly locked and a brake can
  hold a wheel but never reverse it.
- **Torque reactions.** Drive and brake torque react on the axle housings, and prop-shaft torque twists
  axle against chassis, so the body leans and a rear wheel unloads under power as on a real live axle.
- **Contacts.** The body shell, axle housings and tyre sidewalls touch the ground through penalty contacts
  with bristle friction, so the truck can high-centre, slide on its sills and come to rest on its side.

The terrain (`src/terrain.js`) is a seeded 2049 × 2049 heightfield on a 0.5 m grid. The physics samples the
exact triangles the renderer draws at the closest level of detail.

All tuning values are in `src/physics/config.js`, in SI units.

## Tests

```sh
make test            # or: npm test
```

`test/physics.test.mjs` checks the vehicle on analytic ground (settling, holding slopes, acceleration, braking,
cornering, differential locks, landings). `test/world.test.mjs` generates the real world and drives every obstacle.
`test/editor.test.mjs` checks every brush, undo and redo, the saved record and its file format, and drives the
truck up a ramp made with the Ramp tool.

## Layout

```
index.html              page, dashboard markup and styles
src/main.js             boot, input, cameras, effects, frame loop
src/terrain.js          world generation and ground queries
src/terrainEdit.js      brushes, the record of edits and its file format (no drawing, runs under Node)
src/editor/             the terrain editor: camera, tools and panel; undo history; browser storage and files
src/physics/            body, vehicle, drivetrain, config
src/render/             terrain mesh, truck model, sky, trees, particles
src/hud.js, audio.js    instruments and synthesised sound (cross-plane V8 exhaust pulses)
vendor/                 three.js r187 (MIT)
```
