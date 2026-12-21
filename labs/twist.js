// A Low Range lab track. Written by Save lab in the lab editor. The name, the tip and the starts may be edited by hand; leave "data" alone.
export default {
  "format": "low-range-lab",
  "version": 1,
  "id": "twist",
  "name": "Twist",
  "tip": "Offset bumps one wheel track apart lift opposite corners. Open differentials spin the hanging wheels: lock them.",
  "order": 3,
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
      "name": "25 cm bumps",
      "x": -20,
      "z": -16,
      "heading": 0,
      "tip": "Twelve offset bumps, 25 cm high. Low range, both differentials locked.",
      "goal": [
        -20,
        26,
        2.5
      ],
      "run": {
        "throttle": 0.3,
        "cap": 6,
        "seconds": 45
      },
      "expect": {
        "stock": true,
        "swb": true,
        "truck-model": true
      }
    },
    {
      "name": "40 cm bumps",
      "x": 0,
      "z": -16,
      "heading": 0,
      "tip": "Twelve offset bumps, 40 cm high. Low range, both differentials locked.",
      "goal": [
        0,
        26,
        2.5
      ],
      "run": {
        "throttle": 0.3,
        "cap": 6,
        "seconds": 45
      },
      "expect": {
        "stock": true,
        "swb": true,
        "truck-model": true
      }
    },
    {
      "name": "55 cm bumps",
      "x": 20,
      "z": -16,
      "heading": 0,
      "tip": "Twelve offset bumps, 55 cm high. Low range, both differentials locked.",
      "goal": [
        20,
        26,
        2.5
      ],
      "run": {
        "throttle": 0.3,
        "cap": 6,
        "seconds": 45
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
