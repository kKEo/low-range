// A Low Range lab track. Written by Save lab in the lab editor. The name, the tip and the starts may be edited by hand; leave "data" alone.
export default {
  "format": "low-range-lab",
  "version": 1,
  "id": "steps",
  "name": "Steps",
  "tip": "One square step per lane, 20 to 50 cm, on rock. Square up and keep the wheels turning slowly.",
  "order": 1,
  "size": 128,
  "cell": 0.25,
  "level": 10,
  "surface": 3,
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
      "name": "20 cm step",
      "x": -27,
      "z": -10,
      "heading": 0,
      "tip": "A 20 cm step up, then a gentle way down. Low range, both differentials locked.",
      "goal": [
        -27,
        8,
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
      "name": "30 cm step",
      "x": -9,
      "z": -10,
      "heading": 0,
      "tip": "A 30 cm step up, then a gentle way down. Low range, both differentials locked.",
      "goal": [
        -9,
        8,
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
      "name": "40 cm step",
      "x": 9,
      "z": -10,
      "heading": 0,
      "tip": "A 40 cm step up, then a gentle way down. Low range, both differentials locked.",
      "goal": [
        9,
        8,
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
      "name": "50 cm step",
      "x": 27,
      "z": -10,
      "heading": 0,
      "tip": "A 50 cm step up, then a gentle way down. Low range, both differentials locked.",
      "goal": [
        27,
        8,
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
  "data": "H4sIAAAAAAAAE+3PPWtTYQCG4UgnQXFScD2DCJ5CQ6PY0Lzt5NRBxK340dIogTSR9MNBhYKDP0CsdHNyFNQfYNdif4SDjg4d3I06Fbvqk+G6OQ+8h3OG91q6dbt59lSj8aR6MBytr2xW7ao/fDw9Whk87E5vdkejld6gqqvt7mijNxxU7WZdbXS7a1W71Zxp1dWj0XC1W7WXmzP1JD136mqz1x9f7Frrz2ljfMfZ6/XsXN2aqVvN+urvX0bdXx+mx6b1rbWbvc3xy2Cr33/W+Lv9w6WS3gnX+m+l7fz8/Pz8/Pz8/Pz8/Pz8/Pz8/Pz8/Pz8/Pz8/Pz8/Pz8/Pz8/Pz8/Pz8/Pz8/Pz8/Pz8/Pz8/Pwn+FcvlPSS/sbRp058ydqXOvFJ0gT2Zm+vpMfPz8/Pz8/Pz8/Pz8/Pz8/Pz8/Pz8/Pz8/Pz8/Pz8/Pz8/Pz8/Pz8/Pz8/Pz8/Pz8/Pz8/Pz8/Pf6yDpyW+ZPdulPiS/ThX4gu2c/5jJ72kv/H8TCc+aULbPzws6fHz8/Pz8/Pz8/Pz8/Pz8/Pz8/Pz8/Pz8/Pz8/Pz8/Pz8/Pz8/Pz8/Pz8/Pz8/Pz8/Pz8/Pz8/PzH/O/fl/Si/pXd0t6Sf/i8nZJL+o/WijpJf2NF6dLfMnabzvxJdv9Nh/fZLcwAUuWtvNnS9v5s6Xt/NnSdv5saTt/trSdP1vazp8tbefPlrbzZ0vb+bOl7fzZ0nb+bGk7f7a0nT9b2s6fLW3nz5a282dL2/mzpe382dJ2/mxpO3+2tJ0/W9rOny1t58+WtvNnS9v5s6Xt/NnSdv5kn7+W+IJ9eXVQ0ov6778r6SX9+1delvSS/p3vw5Je0r/4fK6kF/VfnCrpJf07d/c66SX9jcsf5uOTJEmSJEmSJEmSJEmSJEmSJEmSJEmSJE1cU5IkSZIkSZIkSZIkSZIkSZIkSZIkSZIkSZIkSZIk6Z/3E20rhEkYkQEA"
};
