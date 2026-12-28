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
      "side": 1.25,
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
