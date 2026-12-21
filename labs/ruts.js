// A Low Range lab track. Written by Save lab in the lab editor. The name, the tip and the starts may be edited by hand; leave "data" alone.
export default {
  "format": "low-range-lab",
  "version": 1,
  "id": "ruts",
  "name": "Ruts",
  "tip": "Six rutted tracks, 64 m each: grass, dirt, sand and mud. Ruts steer the truck, and deep ones leave the axles little room over the crown between them.",
  "order": 10,
  "size": 128,
  "cell": 0.25,
  "level": 10,
  "surface": 0,
  "surfaces": [
    "grass",
    "dirt",
    "gravel",
    "rock",
    "mud",
    "sand",
    "asphalt"
  ],
  "starts": [
    {
      "name": "Grass ruts, 7 cm",
      "x": -40,
      "z": -26,
      "heading": 0,
      "tip": "A grass track with ruts 7 cm deep. High range will do. Let the ruts steer.",
      "goal": [
        -40,
        27,
        2.5
      ],
      "run": {
        "mode": "4H",
        "locks": false,
        "throttle": 0.5,
        "cap": 25
      },
      "expect": {
        "stock": true,
        "swb": true,
        "truck-model": true
      }
    },
    {
      "name": "Dirt ruts, 8 cm",
      "x": -24,
      "z": -26,
      "heading": 0,
      "tip": "A dirt track with ruts 8 cm deep. High range will do. Let the ruts steer.",
      "goal": [
        -24,
        27,
        2.5
      ],
      "run": {
        "mode": "4H",
        "locks": false,
        "throttle": 0.5,
        "cap": 25
      },
      "expect": {
        "stock": true,
        "swb": true,
        "truck-model": true
      }
    },
    {
      "name": "Dirt ruts, 16 cm",
      "x": -8,
      "z": -26,
      "heading": 0,
      "tip": "A dirt track with ruts 16 cm deep. High range will do. Let the ruts steer.",
      "goal": [
        -8,
        27,
        2.5
      ],
      "run": {
        "mode": "4H",
        "locks": false,
        "throttle": 0.5,
        "cap": 25
      },
      "expect": {
        "stock": true,
        "swb": true,
        "truck-model": true
      }
    },
    {
      "name": "Sand ruts, 18 cm",
      "x": 8,
      "z": -26,
      "heading": 0,
      "tip": "A sand track with ruts 18 cm deep. High range will do. Let the ruts steer.",
      "goal": [
        8,
        27,
        2.5
      ],
      "run": {
        "mode": "4H",
        "locks": false,
        "throttle": 0.5,
        "cap": 25
      },
      "expect": {
        "stock": true,
        "swb": true,
        "truck-model": true
      }
    },
    {
      "name": "Mud ruts, 15 cm",
      "x": 24,
      "z": -26,
      "heading": 0,
      "tip": "A mud track with ruts 15 cm deep. Low range, both differentials locked. Let the ruts steer.",
      "goal": [
        24,
        27,
        2.5
      ],
      "run": {
        "throttle": 0.6,
        "cap": 12
      },
      "expect": {
        "stock": true,
        "swb": true,
        "truck-model": true
      }
    },
    {
      "name": "Mud ruts, 30 cm",
      "x": 40,
      "z": -26,
      "heading": 0,
      "tip": "A mud track with ruts 30 cm deep. Low range, both differentials locked. Let the ruts steer.",
      "goal": [
        40,
        27,
        2.5
      ],
      "run": {
        "throttle": 0.6,
        "cap": 12
      },
      "expect": {
        "stock": false,
        "swb": false,
        "truck-model": false
      }
    },
    {
      "name": "Out of dirt ruts",
      "x": -8,
      "z": -26,
      "heading": 0,
      "tip": "Leave the 16 cm dirt ruts to the left and stop between the poles beside the track. Turn in firmly: a wheel that only brushes the wall slides back.",
      "goal": [
        -2,
        6,
        2.5
      ],
      "run": {
        "mode": "4H",
        "locks": false,
        "throttle": 0.5,
        "cap": 15
      },
      "expect": {
        "stock": true,
        "swb": true,
        "truck-model": true
      }
    },
    {
      "name": "Out of mud ruts",
      "x": 24,
      "z": -26,
      "heading": 0,
      "tip": "Leave the 15 cm mud ruts to the left and stop between the poles beside the track. Turn in firmly: a wheel that only brushes the wall slides back.",
      "goal": [
        30,
        6,
        2.5
      ],
      "run": {
        "throttle": 0.6,
        "cap": 12
      },
      "expect": {
        "stock": false,
        "swb": false,
        "truck-model": false
      }
    }
  ],
  "data": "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"
};
