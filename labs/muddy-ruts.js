// A Low Range lab track. Written by Save lab in the lab editor. The name, the tip and the starts may be edited by hand; leave "data" alone.
export default {
  "format": "low-range-lab",
  "version": 3,
  "id": "muddy-ruts",
  "name": "Muddy ruts",
  "tip": "Five dirt tracks with mud in their 16 cm ruts. Shiny mud is slippery, dull mud is sticky, and neither shows how deep it is: watch the dash.",
  "order": 11,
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
      "name": "Shallow, slippery",
      "x": -40,
      "z": -26,
      "heading": 0,
      "tip": "A film of wet mud on hard ground. Little holds the truck back, and little holds it at all: go easy on the throttle. Low range, both differentials locked.",
      "goal": [
        -40,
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
      "name": "Shallow, sticky",
      "x": -24,
      "z": -26,
      "heading": 0,
      "tip": "A film of stiff mud. It grips better than it looks. Low range, both differentials locked.",
      "goal": [
        -24,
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
      "name": "Deep, slippery",
      "x": -8,
      "z": -26,
      "heading": 0,
      "tip": "Ruts full of thin mud, with holes under it. Keep the wheels turning and do not stop. Low range, both differentials locked.",
      "goal": [
        -8,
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
      "name": "Deep, sticky",
      "x": 8,
      "z": -26,
      "heading": 0,
      "tip": "Ruts full of stiff mud, with holes under it. It holds the truck back all the way: keep the power on. Low range, both differentials locked.",
      "goal": [
        8,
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
      "name": "Hidden holes",
      "x": 24,
      "z": -26,
      "heading": 0,
      "tip": "The mud is as level as ever, but the holes under it are deeper than the axles clear. The stock truck grounds here; the Rock crawler kit gets through. Low range, both differentials locked.",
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
        "stock": false,
        "swb": false,
        "truck-model": false
      }
    },
    {
      "name": "Out of muddy ruts",
      "x": -24,
      "z": -26,
      "heading": 0,
      "tip": "Leave the shallow, sticky ruts to the left and stop between the poles beside the track. Turn in firmly, and use the drier spots. Low range, both differentials locked.",
      "goal": [
        -18,
        8,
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
    }
  ],
  "data": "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/5+E8f+M/2f8f/r3f/HHH3/88cc/Cf74448//vinGfzxxx9//PFPgj/++OOPP/5pBn/88ccff/yT4I8//vjjj3+awR9//PHHH/8k+OOfAf+tdz55uFX/zB39zePm945mTYbizGHuyc6d179+PO3+Xa912P3B5+/oHz5ulk+K6X37wmHvnS+c62+Wj6NZE8H4d4tfvKO/WS5p9888jP9n/D/j/xn/z/h/xv8nYfw/4/8Z/5/643/88ccff/zxP/M4/vjjjz/++KcZ/PHHH3/88U+CP/74448//mkGf/zxxx9//JPgjz/++OOPf5rBH3/88ccf/yT4448//vjjn2ay7p91GP/P+H/G/zP+n/H/jP9Pwvh/xv8z/j/9+7/4448//vjjnwR//PHHH3/80wz++OOPP/74J8Eff/zxxx//NIM//vjjjz/+SfDHH3/88cc/zeCPP/74449/Evzxxx//lPtvvfPJw6z7b9U/g/+d/J/sHIbbR5rJ+Osff/zxxx9//M88jj/++OOPP/5pBn/88ccff/yT4I8//vjjj3+awR9//PHHH/8k+OOPP/74459m8Mcff/zxxz8J/vjjjz/++KcZ/PHHH3/88U+CP/74448//mkGf/zxxx9//JPgjz/++OOPf5rBH3/88ccf/yT4448//vjjn2bwxx9//PHHPwn++OOPP/74pxn88ccff/zxT4I//vjjjz/+aQZ//PHHH3/8k+CPP/6p9+99+8Jhz7t6R//eO1847HqtQ0ezJkL3Fyvn+neLXzw0y8fRrImQdX/jZzzxz+jrX/sZz6z654ozh90ffP7O279+PO3+W+988nCr/plz/c3ycTRrMkza/3myk2l/s12Y7cPRnMnwIfu/WfdP+/4//vjjjz/++J95HH/88ccff/zTDP74448//vgnwR9//PHHH/80gz/++OOPP/5J8Mcff/zxxz/NZNw/vL4T/8z6m+u7z7v+Hf9s+IfX+eOPfxL8szH+Y9L6z8L4nwn+WRn/lnX/897/MzH+M+PHP/jjjz/++ON/5nH8M++fheO/Sfu/WfHn+De7x3+T7n+TheM/4zfJP+33v5p0/6es3P9rkr+5P5yjWRNh4v3PvKv4459q/4n3v8u4fxb6v6y//33Y/l8W/LO8/z/p+DcTx3/3//PbWT7+5/wX/vjjjz/+Zx7HH3/88ccf/zSDP/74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"
};
