// A Low Range lab track. Written by Save lab in the lab editor. The name, the tip and the starts may be edited by hand; leave "data" alone.
export default {
  "format": "low-range-lab",
  "version": 1,
  "id": "wading",
  "name": "Wading",
  "tip": "Three gravel fords, 40 cm, 70 cm and 1 m deep. Slow in, steady through: deep water lifts the truck off its wheels.",
  "order": 7,
  "size": 128,
  "cell": 0.25,
  "level": 1.2,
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
      "name": "40 cm ford",
      "x": -24,
      "z": -22.527408175165526,
      "heading": 0,
      "tip": "Water 40 cm deep for 14 m, with 12° ramps in and out. Low range, both differentials locked.",
      "goal": [
        -24,
        22.527408175165526,
        3
      ],
      "run": {
        "throttle": 0.5,
        "cap": 8,
        "seconds": 45
      },
      "expect": {
        "stock": true,
        "swb": true,
        "truck-model": true
      }
    },
    {
      "name": "70 cm ford",
      "x": 0,
      "z": -23.938797208009063,
      "heading": 0,
      "tip": "Water 70 cm deep for 14 m, with 12° ramps in and out. Low range, both differentials locked.",
      "goal": [
        0,
        23.938797208009063,
        3
      ],
      "run": {
        "throttle": 0.5,
        "cap": 8,
        "seconds": 45
      },
      "expect": {
        "stock": true,
        "swb": true,
        "truck-model": true
      }
    },
    {
      "name": "100 cm ford",
      "x": 24,
      "z": -25.3501862408526,
      "heading": 0,
      "tip": "Water 100 cm deep for 14 m, with 12° ramps in and out. Low range, both differentials locked.",
      "goal": [
        24,
        25.3501862408526,
        3
      ],
      "run": {
        "throttle": 0.5,
        "cap": 8,
        "seconds": 45
      },
      "expect": {
        "stock": true,
        "swb": true,
        "truck-model": true
      }
    }
  ],
  "data": "H4sIAAAAAAAAE+3ba4jXdRbHcVdtSTIIoRSKrMmk8j86zkyxo0FSEBZ2cVuGyHLyMpZh486MudC6pWUlY+ElL2MUUplJlKFpV+d3/mpmTnYxkAgGicrSGGQiRDN11tgnZ58evpzTfvf9gg+M4MD3PY9/Z8Jf/zZ6wp/69PlnxYzZLQ9OmVMxpmLW7H9Utkxpuq+xck5jS8uUmU0VpYq5jS2tM2c3VYwZXapobWycXjGmdnRVbani7y2zpzZWjJk0emR16X9495Qq5sycdSbkmtr//NR6pqm6plRdV6qpKtWMLtVUl2r+UqqpK9VWlWpHl66u+v03Whp//3+VZ/4kDz40/faZc878o+mhWbP+1QcAAAAAAAAAAAAAAAAAAAAAAAAAAADI0PzWjdu8F92sndfc3uG96GZtw0t9C+9FN2vlgXWF96Kbta65swvvRTcDANDnx+ID9/2BjHuiucN70c3aF6sOdngvullbdPWVhfeim7V1axsK70U3awf6Ly68F92sddetL7wX3aydaNpeeC+6WTt7XVfhvehm7YKvjxXei27WBj01QLwX3aytuXSweC+6WRu6bZh4L7pZW19fLd6LbtYqf75OvBfdrG1ZfIt4L7pZGzN8kngvulnbUb5fvBfdrI2fNFe8F92sHTqxQLwX3ayN+HiReC+6WWtauUS8F92sbZ66SrwX3awdHfWCeC+6Was79bJ4L7pZm9f5mngvulkrr94k3otu1vo1vivei27WbqwW8V50s9bWu0u8F92sfbp3r3gvulmjn3766aeffvrpp59++umnn3766aeffvrpp59++umnn/6c+hFrfsOwDsui351KTz/psCz63akM6T6/sCz63alU1U8oLIt+dyrD711QWBb97lRqVz5fWBb97lSu73ynsCz63anc3vtlYVn0u1OZXHuksCz63als3dJfLIt+dyrX3jZILIt+dyo7Dw8Vy6LfncrNCyvFsuh3p7Lv4rFiWfS7U7nzvfFiWfS7UzlwR71YFv3uVGYcmSaWRb87le5FzWJZ9LtTab3sUbEs+t2pnJr8pFgW/e5UxpWeEcui353Kwl+fFcui353K7o+eE8ui353KOSteFMui353KrVM2iGXR705l2cg3xbLod6ey/7etYln0u1MZsmebWBb97lTuXrVTLIt+dyprp3WKZdHvTuXbqn1iWfS7Uxl++iuxLPrdqTzwyQGxLPrdqbzRflAsi353Kj2N3WJZ9LtTqa35RSyLfncq9NNPP/30008//fTTTz/99NNPP/30008//fTTTz/99NOfU7+V9W4+l9t56918Lrfz1rv5XG7nrXfzudzOW+/mc7mdt97N53I7b72bz+V23no3n8vtvPVuPpfbeevdfC6389a7+Vxu561387nczlvv5nO5nbfezedyO2+9m8/ldt56N5/L7bz1bj6X23nr3Xwut/PWu/lcbuetd/O53M5b7+ZzuZ233s3ncjtvvZvP5Xbeejefy+289W4+l9t56918Lrfz1rv5XG7nrXfzudzOW+/mc7mdt97N53I7b72bz+V23no3n8vtvPVuPpfbeevdfC6389a7+Vxu563fDeXy7RD99NNPP/30008//fTTTz/99NNPP/30008//fTTTz/99OfUn8q8nuWF96KbtbbLNxbei27W2u/aU3gvullbt+T7wnvRzdrmD3sL70U3a9/MO1e8F92s3Tf4QvFedLN2ZNMV4r3oZm3OhGvEe9HN2skfbhDvRTdrjy2YKN6LbtYGXNQg3otu1pa+PUu8F92sDZ74sHgvuln7/Ojj4r3oZm3QzjbxXnSzVr90mXgvullbc0+7eC+6Weu6aq14L7pZu+T4K+K96GZt2q7XxXvRzdqry98S70U3az81vC/ei27WRlZuF+9FN2vNJ3aL96KbtS27PxPvRTdrx1fsF+9FN2tjp3aJ96KbtUdGfSfei27Wdpw8LN6Lbtb+3Nkj3otu1m5afUy8F92sPT39tHgvulk71N637L3oZq2t96yy96KbtREzBpS9F92sfbp3YNl70c0a/fTTTz/99NNPP/30008//fTTTz/99NNPP/30008//fTn1b9XvBfdrNFPP/30008//fTTTz/99NNPP/30008//fTTTz/99NNPP/359Lf17hLvRTdrN1aLeC+6WevX+K54L7pZK6/eJN6Lbtbmdb4m3otu1upOvSzei27Wjo56QbwX3axtnrpKvBfdrDWtXCLei27WRny8SLwX3awdOrFAvBfdrI2fNFe8F92s7SjfL96LbtbGDJ8k3otu1rYsvkW8F92sVf58nXgvullbX18t3otu1oZuGybei27W1lw6WLwX3awNemqAeC+6Wbvg62OF96KbtbPXdRXei27WTjRtL7wX3ax1160vvBfdrB3ov7jwXnSztm5tQ+G96GZt0dVXFt6Lbta+WHWww3vRzdq4J5o7vBfd/F9+LD5wHwDg/15tzS9iWfS7U6Gffvrpp59++umnn3766aeffvrpp59++umnn3766aeffvrz6e9p7BbLot+dyhvtB8Wy6Hen8sAnB8Sy6HenMvz0V2JZ9LtT+bZqn1gW/e5U1k7rFMui353K3at2imXR705lyJ5tYln0u1PZ/9tWsSz63aksG/mmWBb97lRunbJBLIt+dyrnrHhRLIt+dyq7P3pOLIt+dyoLf31WLIt+dyrjSs+IZdHvTuXU5CfFsuh3p9J62aNiWfS7U+le1CyWRb87lRlHpoll0e9O5cAd9WJZ9LtTufO98WJZ9LtT2XfxWLEs+t2p3LywUiyLfncqOw8PFcui353KtbcNEsui353K1i39xbLod6cyufZIYVn0u1O5vffLwrLod6dyfec7hWXR706lduXzhWXR705l+L0LCsui351KVf2EwrLod6cypPv8wrLod6fS0086LIt+dyrzG4Z1WGb9biaXb2fop59++umnn3766aeffvrpp59++umnn3766aeffvrpp5/+fPqtd/O53M5b7+ZzuZ233s3ncjtvvZvP5Xbeejefy+289W4+l9t56918Lrfz1rv5XG7nrXfzudzOW+/mc7mdt97N53I7b72bz+V23no3n8vtvPVuPpfbeevdfC6389a7+Vxu561387nczlvv5nO5nbfezedyO2+9m8/ldt56N5/L7bz1bj6X23nr3Xwut/PWu/lcbuetd/O53M5b7+ZzuZ233s3ncjtvvZvP5Xbeejefy+289W4+l9t56918Lrfz1rv5XG7nrXfzudzOW+/mc7mdt97N/77ot/+RfLp3YNl70c0a/fTTTz/99NNPP/30008//fTTTz/99NNPP/30008//fTTn0//iBkDyt6Lbtbaes8qey+6WTvU3rfsvehm7enpp8V70c3aTauPifeim7U/d/aI96KbtR0nD4v3opu1R0Z9J96LbtbGTu0S70U3a8dX7BfvRTdrW3Z/Jt6LbtaaT+wW70U3ayMrt4v3opu1nxreF+9FN2uvLn9LvBfdrE3b9bp4L7pZu+T4K+K96Gat66q14r3oZm3NPe3ivehmrX7pMvFedLM2aGebeC+6Wfv86OPivehmbfDEh8V70c3a0rdnifeim7UBFzWI96KbtccWTBTvRTdrJ3+4QbwX3azNmXCNeC+6WTuy6QrxXnSzdt/gC8V70c3aN/POFe9FN2ubP+wtvBfdrK1b8n3hvehmrf2uPYX3opu1tss3Ft6Lbtbm9SwvvBfdrHXNnV14L7pZKw+sK7wX3axteKlv4b3oZu285vYO70U3a/NbN27zXnQzAAAAAAAAAAAAAAAAAAAAAAAAAAAA0usLAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEAG/g1Nm4dgVCEDAA=="
};
