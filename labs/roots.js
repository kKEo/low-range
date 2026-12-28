// A Low Range lab track. Written by Save lab in the lab editor. The name, the tip and the starts may be edited by hand; leave "data" alone.
export default {
  "format": "low-range-lab",
  "version": 1,
  "id": "roots",
  "name": "Roots",
  "tip": "Three lanes between trees, with roots 8, 15 and 22 cm high across the way, and one with stumps to keep between the wheels.",
  "order": 14,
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
      "name": "8 cm roots",
      "x": -30,
      "z": -11,
      "heading": 0,
      "tip": "Roots up to 8 cm high reach into the lane from the trees on either side. Low range, both differentials locked. The trunks are solid.",
      "goal": [
        -30,
        24,
        2.5
      ],
      "run": {
        "throttle": 0.35,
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
      "name": "15 cm roots",
      "x": -10,
      "z": -11,
      "heading": 0,
      "tip": "Roots up to 15 cm high reach into the lane from the trees on either side. Low range, both differentials locked. The trunks are solid.",
      "goal": [
        -10,
        24,
        2.5
      ],
      "run": {
        "throttle": 0.35,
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
      "name": "22 cm roots",
      "x": 10,
      "z": -11,
      "heading": 0,
      "tip": "Roots up to 22 cm high reach into the lane from the trees on either side. Low range, both differentials locked. The trunks are solid.",
      "goal": [
        10,
        24,
        2.5
      ],
      "run": {
        "throttle": 0.35,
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
      "name": "Stumps to straddle",
      "x": 30,
      "z": -11,
      "heading": 0,
      "tip": "Six stumps of 14 cm in the middle of the lane, a few centimetres lower than the differentials. Keep them between the wheels.",
      "goal": [
        30,
        24,
        2.5
      ],
      "run": {
        "throttle": 0.35,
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
