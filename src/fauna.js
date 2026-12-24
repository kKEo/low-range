// The animals: where each kind lives, how many go about together, how fast they are and how close they let a
// truck come. Plain data, no drawing: wildlife.js moves them, render/creatures.js shapes them.
//
// To add a kind, add an entry here and its shape in render/creatures.js.
//
// way     how it gets about: 'walks', 'swims' (under water), 'flies' (lands and takes off), 'soars' (never lands), 'floats' (a flier that rests on water)
// homes   how much it likes each country (habitat.js); it is put down, and wanders, only where this is above 0
// group   how many go together: [fewest, most]
// most    how many may be about at once
// size    height at the shoulder, or length for fish and birds, metres (the drawing is made to it; each animal differs a little)
// walk, run    metres per second; turn: how fast it can turn, radians per second
// wary    how near a standing truck may come before it looks up, metres; shy: before it makes off. A truck on the move is noticed from further away.
// steep   the steepest ground it goes on, rise over run; wade: how deep it goes into water, metres
export const SPECIES = [
  { id: 'bear', name: 'Brown bear', way: 'walks', homes: { forest: 1, edge: 0.25, shore: 0.5 }, group: [1, 2], most: 2, size: 1.05, walk: 0.9, run: 9, turn: 1.6, wary: 42, shy: 20, steep: 0.7, wade: 0.45 },
  { id: 'wolf', name: 'Wolf', way: 'walks', homes: { forest: 0.8, edge: 0.4, rock: 0.35 }, group: [2, 4], most: 5, size: 0.78, walk: 1.3, run: 13, turn: 2.6, wary: 55, shy: 30, steep: 0.8, wade: 0.3 },
  { id: 'fox', name: 'Fox', way: 'walks', homes: { forest: 0.4, edge: 1, meadow: 0.7, dirt: 0.4 }, group: [1, 1], most: 3, size: 0.4, walk: 1.0, run: 11, turn: 3.2, wary: 38, shy: 20, steep: 0.8, wade: 0.1 },
  { id: 'boar', name: 'Wild boar', way: 'walks', homes: { forest: 0.8, mud: 1.5, edge: 0.3 }, group: [2, 5], most: 6, size: 0.8, walk: 0.8, run: 10, turn: 2.0, wary: 34, shy: 18, steep: 0.6, wade: 0.35 },
  { id: 'roe', name: 'Roe deer', way: 'walks', homes: { edge: 1.5, meadow: 1.2, forest: 0.45 }, group: [2, 4], most: 8, size: 0.72, walk: 0.8, run: 15, turn: 2.8, wary: 60, shy: 34, steep: 0.6, wade: 0.3 },
  { id: 'rabbit', name: 'Rabbit', way: 'walks', homes: { meadow: 1.5, edge: 0.8, dirt: 1, sand: 0.4 }, group: [2, 5], most: 9, size: 0.2, walk: 0.7, run: 9, turn: 5, wary: 24, shy: 12, steep: 0.6, wade: 0 },
  { id: 'chamois', name: 'Chamois', way: 'walks', homes: { rock: 1.2, gravel: 0.2 }, group: [2, 5], most: 7, size: 0.78, walk: 0.8, run: 12, turn: 3, wary: 60, shy: 32, steep: 1.5, wade: 0.1 },
  { id: 'trout', name: 'Trout', way: 'swims', homes: { water: 2 }, group: [3, 7], most: 18, size: 0.42, walk: 0.35, run: 3.2, turn: 3, wary: 12, shy: 7, deep: 0.3 },
  { id: 'duck', name: 'Mallard', way: 'floats', homes: { water: 0.8 }, group: [2, 5], most: 8, size: 0.55, walk: 0.35, run: 15, turn: 1.6, wary: 34, shy: 20, deep: 0.2, cruise: 9 },
  { id: 'heron', name: 'Grey heron', way: 'flies', homes: { shore: 1.2 }, group: [1, 1], most: 2, size: 0.95, walk: 0.35, run: 10, turn: 1.2, wary: 45, shy: 28, steep: 0.6, wade: 0.3, cruise: 14 },
  { id: 'crow', name: 'Hooded crow', way: 'flies', homes: { meadow: 0.6, dirt: 0.8, rock: 0.25, sand: 0.5, gravel: 0.4, shore: 0.3 }, group: [2, 6], most: 10, size: 0.48, walk: 0.4, run: 11, turn: 1.8, wary: 26, shy: 15, steep: 0.6, wade: 0, cruise: 10 },
  { id: 'finch', name: 'Songbird', way: 'flies', homes: { forest: 1.2, edge: 1.2, dirt: 0.2 }, group: [3, 8], most: 16, size: 0.19, walk: 0.3, run: 10, turn: 3, wary: 16, shy: 10, steep: 0.6, wade: 0, cruise: 5, perches: true },
  { id: 'buzzard', name: 'Buzzard', way: 'soars', homes: { rock: 0.4, forest: 0.12, meadow: 0.25, edge: 0.15 }, group: [1, 2], most: 3, size: 0.55, walk: 9, run: 12, turn: 0.35, wary: 0, shy: 0, cruise: 38 },
];
export const KIND = Object.fromEntries(SPECIES.map((s, i) => [s.id, i]));
