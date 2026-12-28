// A Low Range lab track. Written by Save lab in the lab editor. The name, the tip and the starts may be edited by hand; leave "data" alone.
export default {
  "format": "low-range-lab",
  "version": 1,
  "id": "logs",
  "name": "Logs",
  "tip": "Logs across the way: 20, 30 and 40 cm, one at an angle, two a wheelbase apart, and ten small ones side by side. Bark is slippery when a wheel spins on it.",
  "order": 13,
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
      "name": "20 cm log",
      "x": -40,
      "z": -10,
      "heading": 0,
      "tip": "One log, 20 cm thick, square on. Low range, both differentials locked.",
      "goal": [
        -40,
        11,
        2.5
      ],
      "run": {
        "throttle": 0.4,
        "cap": 5,
        "seconds": 40
      },
      "expect": {
        "stock": true,
        "swb": true,
        "truck-model": true
      }
    },
    {
      "name": "30 cm log",
      "x": -24,
      "z": -10,
      "heading": 0,
      "tip": "One log, 30 cm thick, square on. The differentials clear it only while a wheel is up on it. Low range, both differentials locked.",
      "goal": [
        -24,
        11,
        2.5
      ],
      "run": {
        "throttle": 0.4,
        "cap": 5,
        "seconds": 40
      },
      "expect": {
        "stock": true,
        "swb": true,
        "truck-model": true
      }
    },
    {
      "name": "40 cm log",
      "x": -8,
      "z": -10,
      "heading": 0,
      "tip": "One log, 40 cm thick: near the limit for the front bumper and more than the axles clear. Low range, both differentials locked.",
      "goal": [
        -8,
        11,
        2.5
      ],
      "run": {
        "throttle": 0.4,
        "cap": 5,
        "seconds": 40
      },
      "expect": {
        "stock": true,
        "swb": true,
        "truck-model": true
      }
    },
    {
      "name": "30 cm log at 45°",
      "x": 8,
      "z": -10,
      "heading": 0,
      "tip": "A 30 cm log lying at 45°. One wheel after the other climbs it, and it pushes the truck sideways. Low range, both differentials locked.",
      "goal": [
        8,
        11,
        2.5
      ],
      "run": {
        "throttle": 0.4,
        "cap": 5,
        "seconds": 40
      },
      "expect": {
        "stock": true,
        "swb": true,
        "truck-model": true
      }
    },
    {
      "name": "Two 30 cm logs",
      "x": 24,
      "z": -10,
      "heading": 0,
      "tip": "Two logs, a wheelbase apart: both axles climb at once. Low range, both differentials locked.",
      "goal": [
        24,
        11,
        2.5
      ],
      "run": {
        "throttle": 0.4,
        "cap": 5,
        "seconds": 40
      },
      "expect": {
        "stock": true,
        "swb": true,
        "truck-model": true
      }
    },
    {
      "name": "Ten 15 cm logs",
      "x": 40,
      "z": -10,
      "heading": 0,
      "tip": "Ten small logs side by side, as a track over soft ground is laid. Slippery, and rough at speed. Low range, both differentials locked.",
      "goal": [
        40,
        11,
        2.5
      ],
      "run": {
        "throttle": 0.4,
        "cap": 5,
        "seconds": 40
      },
      "expect": {
        "stock": true,
        "swb": true,
        "truck-model": true
      }
    }
  ],
  "data": "H4sIAAAAAAAAE82Qv07DMBDGzcrCzFY8MaRSU1UdItEWlgqpA0JIDIjBSZw2womjs1MGxAgTL1AmEHvVB0CCsiGlcwcegYmFmXMAtSjpjmX5u/vd+fOf3uGR/bBGyAUNJERMU4cKeV4FFvd5VXMAFsbUokMOKpQxdeoWVSkEzOOKOie0D0wprPshaBRMh1xgANI7Q4lSH1fFYiNMJQMmND21aAIyyfd7Mg4DDlh1QTJfcBZgnEhl3NxUDRZeSjAXRci+SXQaJXlNamUcFec+dRp2rZG7uxzd7Zr1r2Yd76lDgVdrNr4j8wcGAjeh3cx/7CDEJzlxKoR5H/N/kktCSOUFFzLLbjqzrNci5LnztvHaRp3+8tvRaImT6aI/W+a7JB93S/37xgf55Knok/N2kVf2Fudu/uE768etcj4v5ePuVnuFTykPgutSPu7el/LP7ccV/vNSfvX+UeBfOq/B2ywDAAA="
};
