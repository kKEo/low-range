// A Low Range lab track. Written by Save lab in the lab editor. The name, the tip and the starts may be edited by hand; leave "data" alone.
export default {
  "format": "low-range-lab",
  "version": 1,
  "id": "breakover",
  "name": "Ridges and ditches",
  "tip": "Sharp ridges and V-shaped ditches, 1 m high or deep. They find the limits of the belly, the nose and the tail.",
  "order": 5,
  "size": 128,
  "cell": 0.25,
  "level": 10,
  "surface": 1,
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
      "name": "Ridge, 12° faces",
      "x": -36,
      "z": -13.704630109478455,
      "heading": 0,
      "tip": "A ridge with 12° faces. Low range, both differentials locked. Slow enough not to land on the belly.",
      "goal": [
        -36,
        13.704630109478455,
        2.5
      ],
      "run": {
        "throttle": 0.4,
        "cap": 5
      },
      "expect": {
        "stock": true,
        "swb": true,
        "truck-model": true
      }
    },
    {
      "name": "Ridge, 18° faces",
      "x": -18,
      "z": -12.077683537175254,
      "heading": 0,
      "tip": "A ridge with 18° faces. Low range, both differentials locked. Slow enough not to land on the belly.",
      "goal": [
        -18,
        12.077683537175254,
        2.5
      ],
      "run": {
        "throttle": 0.4,
        "cap": 5
      },
      "expect": {
        "stock": true,
        "swb": true,
        "truck-model": true
      }
    },
    {
      "name": "Ridge, 25° faces",
      "x": 0,
      "z": -11.144506920509558,
      "heading": 0,
      "tip": "A ridge with 25° faces. Low range, both differentials locked. Slow enough not to land on the belly.",
      "goal": [
        0,
        11.144506920509558,
        2.5
      ],
      "run": {
        "throttle": 0.4,
        "cap": 5
      },
      "expect": {
        "stock": true,
        "swb": true,
        "truck-model": true
      }
    },
    {
      "name": "Ditch, 20° faces",
      "x": 18,
      "z": -11.747477419454622,
      "heading": 0,
      "tip": "A ditch with 20° faces. Low range, both differentials locked. Slow enough not to land on the bumper.",
      "goal": [
        18,
        11.747477419454622,
        2.5
      ],
      "run": {
        "throttle": 0.4,
        "cap": 5
      },
      "expect": {
        "stock": true,
        "swb": true,
        "truck-model": true
      }
    },
    {
      "name": "Ditch, 30° faces",
      "x": 36,
      "z": -10.732050807568877,
      "heading": 0,
      "tip": "A ditch with 30° faces. Low range, both differentials locked. Slow enough not to land on the bumper.",
      "goal": [
        36,
        10.732050807568877,
        2.5
      ],
      "run": {
        "throttle": 0.4,
        "cap": 5
      },
      "expect": {
        "stock": true,
        "swb": true,
        "truck-model": true
      }
    }
  ],
  "data": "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"
};
