// A Low Range lab track. Written by Save lab in the lab editor. The name, the tip and the starts may be edited by hand; leave "data" alone.
export default {
  "format": "low-range-lab",
  "version": 1,
  "id": "boulders",
  "name": "Boulders",
  "tip": "Single rocks to pick a line through, up to 20, 35 and 50 cm, and a lane with a rock under each wheel track in turn.",
  "order": 15,
  "size": 128,
  "cell": 0.25,
  "level": 10,
  "surface": 2,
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
      "name": "Rocks to 20 cm",
      "x": -30,
      "z": -11,
      "heading": 0,
      "tip": "Single rocks up to 20 cm high, a couple of metres apart. Low range, both differentials locked. Put a tyre on the ones that the axles do not clear.",
      "goal": [
        -30,
        28,
        3
      ],
      "side": 3,
      "run": {
        "throttle": 0.4,
        "cap": 5,
        "seconds": 60
      },
      "expect": {
        "stock": true,
        "swb": true,
        "truck-model": true
      }
    },
    {
      "name": "Rocks to 35 cm",
      "x": -10,
      "z": -11,
      "heading": 0,
      "tip": "Single rocks up to 35 cm high, a couple of metres apart. Low range, both differentials locked. Put a tyre on the ones that the axles do not clear.",
      "goal": [
        -10,
        28,
        3
      ],
      "side": 3,
      "run": {
        "throttle": 0.4,
        "cap": 5,
        "seconds": 60
      },
      "expect": {
        "stock": false,
        "swb": true,
        "truck-model": false
      }
    },
    {
      "name": "Rocks to 50 cm",
      "x": 10,
      "z": -11,
      "heading": 0,
      "tip": "Single rocks up to 50 cm high, a couple of metres apart. Low range, both differentials locked. Put a tyre on the ones that the axles do not clear.",
      "goal": [
        10,
        28,
        3
      ],
      "side": 3,
      "run": {
        "throttle": 0.4,
        "cap": 5,
        "seconds": 60
      },
      "expect": {
        "stock": false,
        "swb": false,
        "truck-model": false
      }
    },
    {
      "name": "Left, right, left",
      "x": 30,
      "z": -11,
      "heading": 0,
      "tip": "Eight rocks of 30 cm, under the right wheels and the left in turn. The truck rocks from side to side. Low range, both differentials locked.",
      "goal": [
        30,
        28,
        3
      ],
      "side": 1.25,
      "run": {
        "throttle": 0.4,
        "cap": 5,
        "seconds": 60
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
