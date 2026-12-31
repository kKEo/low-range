// The lab tracks in this folder. Rebuilt by the dev server and by "make labs": do not edit by hand.
export default [
  {
    "id": "steps",
    "name": "Steps",
    "tip": "One square step per lane, 20 to 50 cm, on rock. Square up and keep the wheels turning slowly.",
    "size": 128,
    "cell": 0.25,
    "starts": 4,
    "order": 1
  },
  {
    "id": "climbs",
    "name": "Climbs",
    "tip": "Five gravel ramps, 20° to 40°, each 5 m high with a level top.",
    "size": 128,
    "cell": 0.25,
    "starts": 5,
    "order": 2
  },
  {
    "id": "twist",
    "name": "Twist",
    "tip": "Offset bumps one wheel track apart lift opposite corners. Open differentials spin the hanging wheels: lock them.",
    "size": 128,
    "cell": 0.25,
    "starts": 3,
    "order": 3
  },
  {
    "id": "side-slopes",
    "name": "Side slopes",
    "tip": "Five banks to drive along, 20° to 40°, high side on the left. Watch the roll gauge and steer downhill if it starts to go.",
    "size": 128,
    "cell": 0.25,
    "starts": 5,
    "order": 4
  },
  {
    "id": "breakover",
    "name": "Ridges and ditches",
    "tip": "Sharp ridges and V-shaped ditches, 1 m high or deep. They find the limits of the belly, the nose and the tail.",
    "size": 128,
    "cell": 0.25,
    "starts": 5,
    "order": 5
  },
  {
    "id": "mud",
    "name": "Mud",
    "tip": "Three troughs of deep mud, 30, 50 and 80 cm. Momentum and wheel speed; air down for a longer footprint.",
    "size": 128,
    "cell": 0.25,
    "starts": 3,
    "order": 6
  },
  {
    "id": "wading",
    "name": "Wading",
    "tip": "Three gravel fords, 40 cm, 70 cm and 1 m deep. Slow in, steady through: deep water lifts the truck off its wheels.",
    "size": 128,
    "cell": 0.25,
    "starts": 3,
    "order": 7
  },
  {
    "id": "surfaces",
    "name": "Surfaces",
    "tip": "Five level strips, 180 m long: asphalt, gravel, dirt, grass and sand. Time the same 100 m on each.",
    "size": 192,
    "cell": 0.5,
    "starts": 5,
    "order": 8
  },
  {
    "id": "rocks",
    "name": "Rocks",
    "tip": "Three rock fields: rocks up to 25, 40 and 60 cm. Put the tyres on top of the rocks, not the differentials.",
    "size": 128,
    "cell": 0.25,
    "starts": 3,
    "order": 9
  },
  {
    "id": "ruts",
    "name": "Ruts",
    "tip": "Six rutted tracks, 64 m each: grass, dirt, sand and mud. Ruts steer the truck, and deep ones leave the axles little room over the crown between them.",
    "size": 128,
    "cell": 0.25,
    "starts": 8,
    "order": 10
  },
  {
    "id": "muddy-ruts",
    "name": "Muddy ruts",
    "tip": "Five dirt tracks with mud in their 16 cm ruts. Shiny mud is slippery, dull mud is sticky, and neither shows how deep it is: watch the dash.",
    "size": 128,
    "cell": 0.25,
    "starts": 6,
    "order": 11
  },
  {
    "id": "wildlife",
    "name": "Wildlife",
    "tip": "Woods, a lake, crags and a wallow, each with the animals that live there. Drive slowly and stop: they let a quiet truck come closer.",
    "size": 256,
    "cell": 0.5,
    "starts": 5,
    "order": 12
  },
  {
    "id": "logs",
    "name": "Logs",
    "tip": "Logs across the way: 20, 30 and 40 cm, one at an angle, two a wheelbase apart, and ten small ones side by side. Bark is slippery when a wheel spins on it.",
    "size": 128,
    "cell": 0.25,
    "starts": 6,
    "order": 13
  },
  {
    "id": "roots",
    "name": "Roots",
    "tip": "Three lanes between trees, with roots 8, 15 and 22 cm high across the way, and one with stumps to keep between the wheels.",
    "size": 128,
    "cell": 0.25,
    "starts": 4,
    "order": 14
  },
  {
    "id": "boulders",
    "name": "Boulders",
    "tip": "Single rocks to pick a line through, up to 20, 35 and 50 cm, and a lane with a rock under each wheel track in turn.",
    "size": 128,
    "cell": 0.25,
    "starts": 4,
    "order": 15
  },
  {
    "id": "forest-trail",
    "name": "Forest trail",
    "tip": "A rutted track through the woods, with logs across it, roots, rocks and stumps. Three straights of it are timed.",
    "size": 192,
    "cell": 0.5,
    "starts": 4,
    "order": 16
  },
  {
    "id": "puddles-and-pools",
    "name": "Puddles and pools",
    "tip": "Puddles to take at speed, and pools to cross at a crawl. Murky water hides the bottom: watch the depth on the dash.",
    "size": 192,
    "cell": 0.25,
    "starts": 10,
    "order": 17
  },
  {
    "id": "pine-forest",
    "name": "Pine forest",
    "tip": "A winding trail through a pine forest, 640 m from end to end, with two hairpins and 19 m of climbs. Logs, roots and rocks lie on it: pick a line, and mind your speed. It forks twice, and the ways join again.",
    "size": 256,
    "cell": 0.5,
    "starts": 1,
    "order": 18,
    "trail": true
  },
  {
    "id": "boulder-gully",
    "name": "Boulder gully",
    "tip": "A rock crawl up a gully in the rocky upland: 240 m between two banks of boulders, climbing 27 m, with slab after slab in the way, up to 28 cm high. Low range, both differentials locked, and at a crawl.",
    "size": 128,
    "cell": 0.5,
    "starts": 1,
    "order": 19,
    "trail": "crawl"
  },
  {
    "id": "quarry-ring",
    "name": "Quarry ring",
    "tip": "A gravel circuit in the rocky upland: a lap of 350 m that bulges in and out, with 10 m of climbs and a rock here and there. A race over 3 laps: the green poles are the line, and every lap is timed.",
    "size": 192,
    "cell": 0.5,
    "starts": 1,
    "order": 20,
    "trail": "circuit"
  },
  {
    "id": "fire-break",
    "name": "Fire break",
    "tip": "A hill climb up a fire break in a pine forest: 140 m of gravel that gain 35 m, as steep as 16° and steep all the way. A sprint against the clock, in low range with both differentials locked.",
    "size": 192,
    "cell": 0.5,
    "starts": 1,
    "order": 21,
    "trail": "hill"
  },
  {
    "id": "crossways",
    "name": "Crossways",
    "tip": "A figure of eight through mixed woodland: a lap of 460 m on hardpack dirt, whose two loops meet in a crossing at a right angle. A race over 3 laps: look out for whoever comes the other way.",
    "size": 192,
    "cell": 0.5,
    "starts": 1,
    "order": 22,
    "trail": "eight"
  },
  {
    "id": "trials-ground",
    "name": "Trials ground",
    "tip": "A trials course in the rocky upland: four gullies side by side on one hillside, 74 to 133 m long, down and up by turns, each with slab after slab in the way. Keys 1 to 4 pick a section, and a path leads from each finish to the next start.",
    "size": 192,
    "cell": 0.5,
    "starts": 4,
    "order": 23,
    "trail": "trials"
  },
  {
    "id": "dirt-n-mud",
    "name": "Dirt n Mud",
    "tip": "",
    "size": 128,
    "cell": 0.25,
    "starts": 0
  }
];
