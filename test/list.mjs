// The tests, once: what each is called, which category it is in, how to run it, and which files it stands for. Data only.
// tools/test.mjs runs them and picks from them; `make test-list` prints them. test/tests.test.mjs holds this file to the folder.
// Adding a test: put test/<name>.test.mjs in TESTS, and the files it stands for into RULES if it does not load them itself.

/** The categories, in the words `make test-list` shows. */
export const CATEGORIES = {
  driving: 'how the truck drives, and the record of how it always did',
  truck: 'the vehicles, their upgrades, and the truck as it is drawn',
  ground: 'the open world, the terrain editor, what lies and lives on the ground, and drawing it',
  labs: 'the lab tracks, their lanes and files, and the trail maps',
  page: 'the start card, the New trail form and the touch controls',
  online: 'driving together, and online games without a network',
  server: 'the game server, its record of activity and its dashboard (needs Node.js 24)',
  mods: 'the game mods, and the tests they bring',
  tools: 'this list, and what is picked from it for a change',
};

const test = (name, category, seconds, what, more) => ({ name, category, seconds, what, run: [`test/${name}.test.mjs`], ...more });

/**
 * Every test in the order of the full run. seconds: about how long it takes, measured alone. run: what Node.js is started with. through: it also runs for
 * whatever it loads through other files, not only for what it loads itself. brings: the files it starts, when `run` is not the test file itself.
 */
export const TESTS = [
  test('physics', 'driving', 8, 'the truck on analytic ground, the tyre models'),
  test('damage', 'driving', 20, 'what wears and breaks a truck, what a broken part does, the repair'),
  test('recovery', 'driving', 19, 'back on its wheels: where the truck is put, that it does no damage, how long it is held'),
  test('vehicles', 'truck', 1, 'vehicle files, building a vehicle from its spec'),
  test('upgrades', 'truck', 10, 'what fits, what each upgrade does to the driving'),
  test('suspension', 'truck', 1, 'the drawn running gear holds together'),
  test('powertrain', 'truck', 30, 'the drawn engine, gearbox, exhaust and steering'),
  test('loose', 'truck', 2, 'what is seen of damage: the wheel that rolls away, worn parts and dents as drawn, steam, the words'),
  test('driver', 'truck', 1, 'the figure at the wheel'),
  test('models', 'truck', 1, 'model files (.glb)'),
  test('world', 'ground', 27, 'the open world, its obstacles, trails and pools'),
  test('editor', 'ground', 11, 'the brushes, undo, the saved record'),
  test('fingers', 'ground', 2, 'the terrain editor on a touch screen: which finger does what, the words without keys'),
  test('labs', 'labs', 14, 'lab files, ruts and pools on a pad, lanes, the dev server'),
  test('trail', 'labs', 82, 'the trail maps, driven to the finish'),
  test('kinds', 'labs', 125, 'the other kinds of track, driven to the finish'),
  test('trials', 'labs', 22, 'the trials course: its sections, their starts and lanes, driven to the finish'),
  test('trailForm', 'page', 12, 'the New trail form'),
  test('props', 'ground', 2, 'trees, posts, rocks and logs'),
  test('nature', 'ground', 3, 'undergrowth and animals'),
  test('graphics', 'ground', 3, 'graphics levels, the water as drawn, the camera'),
  test('commands', 'driving', 6, 'commands, record and replay, the bench driver'),
  test('touch', 'page', 1, 'the touch controls'),
  test('together', 'online', 2, 'driving together through the dev server'),
  test('online', 'online', 14, 'online games: messages, trucks that meet, driving ahead of the server'),
  test('server', 'server', 102, 'the game server through its door'),
  test('activity', 'server', 25, 'the record of activity'),
  test('report', 'server', 1, 'what the page tells the server'),
  test('dashboard', 'server', 15, 'the dashboard'),
  test('mods', 'mods', 37, 'what a mod may do and is handed'),
  test('startCard', 'page', 1, 'the start card, and the page read as text'),
  test('modsOwn', 'mods', 71, 'the tests in mods/<id>/test.mjs', { run: ['tools/mods.mjs', 'test'], brings: /^mods\/[^/]+\/test\.mjs$/ }),
  test('tests', 'tools', 9, 'this list and its rules, reading the changes from git, the make targets, the runner'),
  test('baseline', 'driving', 131, 'every lab start driven, to the last bit as recorded', { through: true }),   // whatever alters how a truck drives has to run it
];

/**
 * Which tests stand for which files, for `make test-changed`. The first rule that holds a file counts. `files`: paths with a space between them; one that
 * ends in / is a folder and all in it. `run`: tests and categories by name (a name that is both is the category; server.test.mjs is the test).
 * To these come the tests that load the changed file or read it as text, which tools/test.mjs finds in their source. `only: true` keeps those out: nearly every
 * test needs the module to have a ground or a truck at all, and `why` says which of them really look at it. A file under no rule that no test loads runs everything.
 */
export const RULES = [
  // How the truck drives
  { files: 'src/physics/recovery.js', run: 'recovery damage online.test.mjs commands', only: true, why: 'where a recovery puts the truck, and that it does no harm. Nothing else of the driving asks for it' },
  { files: 'src/physics/contact.js src/predict.js', run: 'online.test.mjs', why: 'trucks that meet, and driving ahead of the server: only online games have that' },
  { files: 'src/tuning.js', run: 'damage server.test.mjs labs.test.mjs startCard', only: true, why: 'how much damage a hit does, and the file that says so. The others drive without damage' },
  { files: 'src/physics/', run: 'driving truck world labs.test.mjs props online.test.mjs', only: true, why: 'how the truck drives: the tests that drive it and look at how it goes. The others need a truck, whichever way it drives' },
  { files: 'src/vehicles.js src/upgrades.js vehicles/', run: 'truck commands startCard baseline', why: 'the vehicles: how they are built, drawn, picked and driven' },
  { files: 'src/model.js models/ tools/models.mjs tools/make-model.mjs', run: 'models vehicles props', why: 'model files, of the truck and of the post' },
  { files: 'src/driver.js', run: 'commands baseline mods', why: 'the bench driver, which the gold times and the robots steer by' },
  { files: 'src/commands.js', run: 'commands baseline mods online', why: 'the commands go through the replay, the rules of mods and the line to others' },
  { files: 'src/world.js', run: 'commands baseline mods online labs.test.mjs world report graphics', only: true, why: 'the clock, also when the computer is too slow for it, the rules and the timed runs. The others only need a world to stand in' },

  // The ground
  { files: 'src/terrainEdit.js', run: 'ground labs physics upgrades together server.test.mjs baseline', only: true, why: 'the ground as it is shaped and as a file holds it, and how much of a file from a stranger the server reads. The others only need a ground to stand on' },
  { files: 'src/terrain.js src/surfaces.js src/props.js src/rutMud.js', run: 'ground labs physics upgrades together baseline', only: true, why: 'the ground under the wheels, in the world, the labs and the trail maps. The others only need a ground to stand on' },
  { files: 'src/lying.js src/pools.js', run: 'ground labs.test.mjs physics together baseline', only: true, why: 'rocks, logs and water, in the world and in the labs. The others only need a ground to stand on' },
  { files: 'src/poolEdit.js', run: 'editor labs.test.mjs', only: true, why: 'the Water tool. Others only make their pools with it' },
  { files: 'src/lab.js', run: 'labs commands baseline props startCard trailForm online server.test.mjs', only: true, why: 'the lab format, its timed runs and its limits, as to how much a small file may unpack to: in the folder, in the page, in online games and sent by strangers to the server. The others only need a lab' },
  { files: 'src/lanes.js', run: 'labs commands baseline mods', only: true, why: 'the timed lanes, which the bench follows and Challenges plays on. The server only passes them on' },
  { files: 'src/trail.js', run: 'trail kinds trials trailForm mods', why: 'the trail maps, and in Challenges the pace that their obstacles allow' },
  { files: 'src/habitat.js src/flora.js src/fauna.js src/wildlife.js src/nature.js', run: 'nature', why: 'undergrowth and animals' },
  { files: 'src/editor/', run: 'editor fingers labs.test.mjs trailForm startCard', why: 'the terrain editor and what it saves' },
  { files: 'labs/', run: 'labs.test.mjs commands baseline props mods online.test.mjs startCard', why: 'the labs themselves: each is driven, listed on the start card and has its gold times, and online games are driven on five of them' },

  // What is drawn
  { files: 'src/loose.js src/damagePanel.js src/render/wheels.js src/render/dents.js', run: 'loose vehicles touch startCard', why: 'damage as the page shows it' },
  { files: 'src/render/truck.js src/render/body.js src/render/cab.js src/render/driver.js src/render/instruments.js src/render/movers.js src/render/shapes.js src/render/suspension.js src/render/powertrain.js src/render/models.js src/render/modelView.js src/render/preview.js src/render/views.js src/render/others.js src/render/dirt.js src/render/tracks.js', run: 'vehicles suspension powertrain driver models', why: 'the truck as it is drawn' },
  { files: 'src/render/terrainMesh.js src/render/soil.js src/render/pools.js src/render/groundMap.js src/render/cameraRig.js src/render/lens.js src/graphics.js', run: 'graphics vehicles', why: 'the ground as it is drawn, and what is laid over the picture' },
  { files: 'src/render/world.js src/render/effects.js src/render/lying.js src/render/grain.js', run: 'labs.test.mjs props graphics vehicles', why: 'what is drawn on the ground' },
  { files: 'src/render/plants.js src/render/leaves.js src/render/flora.js src/render/creatures.js src/render/animals.js', run: 'nature', why: 'undergrowth and animals as they are drawn' },
  { files: 'vendor/', run: 'vehicles suspension powertrain driver models ground page', why: 'three.js, for all that draws' },

  // The page
  { files: 'index.html src/main.js src/startCard.js src/trailForm.js src/onlineCard.js src/workshop.js src/garage.js src/hud.js src/audio.js src/fullscreen.js src/input.js src/touch.js src/net.js src/gameLine.js', run: 'page', why: 'the page, which its tests read as text where it needs a browser' },

  // Driving together, the game server, game mods
  { files: 'src/together.js', run: 'online mods props', only: true, why: 'the messages, the poses and the fingerprint of the ground, which the gold times go by. The others only ask for that fingerprint' },
  { files: 'src/online.js', run: 'online report server.test.mjs', why: 'what page and game server say to each other' },
  { files: 'src/tally.js src/report.js', run: 'report online.test.mjs activity dashboard', why: 'what goes on record of a drive' },
  { files: 'src/mods.js src/modHost.js', run: 'mods touch startCard', why: 'the frame of the game mods' },
  { files: 'mods/', run: 'mods touch startCard server.test.mjs online.test.mjs', why: 'the game mods, their list and their buttons, and their rules, which the game server has on every truck' },
  { files: 'server/dashboard/ server/dashboard.mjs', run: 'dashboard', why: 'the dashboard' },
  { files: 'server/game.mjs server/worker.mjs server/online.mjs', run: 'server online.test.mjs mods', why: 'the games on the server, and the rules of the mods on their trucks' },
  { files: 'server/tuning.mjs', run: 'server.test.mjs labs.test.mjs', why: 'the file with the numbers, which the game server and the dev server read' },
  { files: 'server/check.mjs', run: 'server.test.mjs labs.test.mjs props report', why: 'whether a track is fit for others' },
  { files: 'server/', run: 'server', why: 'the game server' },
  { files: 'manifest.webmanifest icons/', run: 'dashboard', why: 'the game server does not start without them' },
  { files: 'deploy/', run: '', why: 'how the server is put on the air: only the files a test reads count' },

  // Tools
  { files: 'tools/labs.mjs', run: 'labs.test.mjs startCard baseline', only: true, why: 'the labs folder. The others only read a lab with it' },
  { files: 'tools/bench.mjs tools/baseline.mjs tools/digest.mjs test/baseline.json', run: 'commands baseline mods', why: 'the bench and the record of the driving, which the gold times go by' },
  { files: 'tools/vehicles.mjs', run: 'vehicles upgrades baseline', only: true, why: 'the vehicles folder. The others only load a vehicle with it' },
  { files: 'tools/ws.mjs tools/modRooms.mjs', run: 'together labs.test.mjs mods server.test.mjs', why: 'the WebSocket and the rooms of mods, on the dev server and on the game server' },
  { files: 'tools/serve.mjs tools/drive.mjs tools/robot.mjs', run: 'together labs.test.mjs mods', why: 'the dev server and the robots on it' },
  { files: 'tools/mods.mjs', run: 'mods', why: 'the mods folder' },
  { files: 'tools/make-labs.mjs', run: '', why: 'writes the starter labs: the tests look at the labs it wrote' },
  { files: 'tools/site.mjs', run: '', why: 'builds the public site and checks its links itself: try it with make site' },
  { files: 'package.json', run: 'tests startCard', why: 'npm test, and that Node.js takes the files of src/ for modules, which any test that loads them shows' },
  { files: 'tools/test.mjs test/list.mjs Makefile', run: 'tests', why: 'how the tests are run and picked. No test holds anything else of it, and running this one shows that the runner works' },
  { files: 'test/', run: 'tests', why: 'a test runs itself, a helper the tests that load it, and the list has to name each' },

  // The rest
  { files: 'README.md', run: 'tests', why: 'its table of the categories. Its tables of what a mod is handed are held to the code as well' },
  { files: 'landing/ infra/ .github/ Dockerfile .dockerignore .gitignore', run: '', why: 'no test looks at it' },
];
