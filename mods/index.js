// The game mods in this folder. Rebuilt by the dev server and by "make mods": do not edit by hand.
export default [
  {
    "id": "challenges",
    "name": "Challenges",
    "tip": "Drive the timed lanes with ten eggs on board. Hard knocks break them.",
    "parts": [
      "rules",
      "page",
      "server",
      "robot",
      "track"
    ],
    "keeps": "results"
  },
  {
    "id": "horn",
    "name": "Horn",
    "tip": "U, or its button on a touch screen, sounds the horn, and the other drivers with this mod hear it.",
    "parts": [
      "page",
      "server"
    ],
    "needs": "server"
  }
];
