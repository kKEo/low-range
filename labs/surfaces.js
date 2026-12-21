// A Low Range lab track. Written by Save lab in the lab editor. The name, the tip and the starts may be edited by hand; leave "data" alone.
export default {
  "format": "low-range-lab",
  "version": 1,
  "id": "surfaces",
  "name": "Surfaces",
  "tip": "Five level strips, 180 m long: asphalt, gravel, dirt, grass and sand. Time the same 100 m on each.",
  "order": 8,
  "size": 192,
  "cell": 0.5,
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
      "name": "Asphalt, 100 m",
      "x": -32,
      "z": -84,
      "heading": 0,
      "tip": "100 m from a standstill on asphalt, then 70 m to stop in.",
      "goal": [
        -32,
        16,
        4
      ],
      "run": {
        "mode": "4H",
        "locks": false,
        "throttle": 1,
        "cap": 250
      },
      "expect": {
        "stock": true,
        "swb": true,
        "truck-model": true
      }
    },
    {
      "name": "Gravel, 100 m",
      "x": -16,
      "z": -84,
      "heading": 0,
      "tip": "100 m from a standstill on gravel, then 70 m to stop in.",
      "goal": [
        -16,
        16,
        4
      ],
      "run": {
        "mode": "4H",
        "locks": false,
        "throttle": 1,
        "cap": 250
      },
      "expect": {
        "stock": true,
        "swb": true,
        "truck-model": true
      }
    },
    {
      "name": "Dirt, 100 m",
      "x": 0,
      "z": -84,
      "heading": 0,
      "tip": "100 m from a standstill on dirt, then 70 m to stop in.",
      "goal": [
        0,
        16,
        4
      ],
      "run": {
        "mode": "4H",
        "locks": false,
        "throttle": 1,
        "cap": 250
      },
      "expect": {
        "stock": true,
        "swb": true,
        "truck-model": true
      }
    },
    {
      "name": "Grass, 100 m",
      "x": 16,
      "z": -84,
      "heading": 0,
      "tip": "100 m from a standstill on grass, then 70 m to stop in.",
      "goal": [
        16,
        16,
        4
      ],
      "run": {
        "mode": "4H",
        "locks": false,
        "throttle": 1,
        "cap": 250
      },
      "expect": {
        "stock": true,
        "swb": true,
        "truck-model": true
      }
    },
    {
      "name": "Sand, 100 m",
      "x": 32,
      "z": -84,
      "heading": 0,
      "tip": "100 m from a standstill on sand, then 70 m to stop in.",
      "goal": [
        32,
        16,
        4
      ],
      "run": {
        "mode": "4H",
        "locks": false,
        "throttle": 1,
        "cap": 250
      },
      "expect": {
        "stock": true,
        "swb": true,
        "truck-model": true
      }
    }
  ],
  "data": "H4sIAAAAAAAAE+3bvWrbUBiAYbkQXYjmY4gk589TL6BDKd1KB5eoweDYRXHaofTe67RgazhgSynlKHkePNjY74cw0vaddx8+lm8nWfaz+Lpp7xfbYl6sNj+m7WJ910y3TdsulusiFN+b9mG5WRfzMhQPTXNbzGfl+SwU39rNl6aYfyrPQ0qvz6HYLle7C7uc/X338HSNoQp1mIXrcPPnV2UoL0J5GcqrUF6HqgpVHapZqC5CdRPq81CXod4Vl6G+CvV1qG+eprbN06zp7m+4f7x9v9zuPqwfV6tfGQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAPCP5Ht6vV6v1+v1er1e/7J7eBny6KPwJqbz/WRPr9fr9Xq9Xq/X68fSZ/CKTQY9Cmd7er1er9fr9Xq9Xj+WvkcEL87ZMx8FvV6v1+v1er1erx9LP0x06UCv1+v1er1er9fr9Xp9on0eHTWe8wt6vV6v1+v1er1er9frj/cd2ekOSwd6vV6v1+v1er1er9fr0+87evTRSXq9Xq/X6/V6vV6v1+sT7YeJLh3o9Xq9Xq/X6/V6vV6vT7TPo6PGc35Br9fr9Xq9Xq/X6/V6/fG+IzvdYelAr9fr9Xq9Xq/X6/V6ffp9R48+Okmv1+v1er1er9fr9Xp9ov0w0aUDvV6v1+v1er1er9fr9Yn2eXTUeM4v6PV6vV6v1+v1er1erz/ed2SnOywd6PV6vV6v1+v1er1er0+/7+jRRyfp9Xq9Xq/X6/V6vV6vT7QfJrp0oNfr9Xq9Xq/X6/V6vT7RPo+OGs/5Bb1er9fr9Xq9Xq/X6/XH+47sdIelA71er9fr9Xq9Xq/X6/Xp9x09+ugkvV6v1+v1er1er9fr9Yn2w0SXDvR6vV6v1+v1er1eD4nKo7fyeM4v6PV6vV6v1+v1ev3/6jMYscmgW/mwdKDX6/V6vV6v1+v1r6XvEUFyzp55K+v1er1er9fr9Xr9a+lhzH4DAy+PIUiBBwA="
};
