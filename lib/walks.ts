/** A stretch of a place's story, from and to, 0 to 1. It plays while the words beside it are being read. */
export type Stretch = readonly [number, number];

/**
 * How each case study walks through its place. Numbers never go down inside one walk: the walker does not go backwards.
 * The camera for each part is in the place itself, in `view`, counted in the same order: title, problem, solution, every step, what I built, results.
 */
export type Walk = {
  /** How many seconds the whole story takes. */
  pace: number;
  title: Stretch; problem: Stretch; solution: Stretch; steps: readonly Stretch[]; built: Stretch; results: Stretch;
};

export const WALKS: Record<string, Walk> = {
  // everything is lit, then dark. A question, two that answer, one word made of both and a whale made of their light; then a change, and a yes that wakes the whole coast
  dvindex: {
    pace: 30,
    title: [0, 0.02],
    problem: [0.067, 0.12],
    solution: [0.137, 0.167],
    steps: [[0.172, 0.245], [0.257, 0.335], [0.337, 0.346], [0.354, 0.642], [0.65, 0.735], [0.752, 0.885]],
    built: [0.9, 0.91],
    results: [0.965, 1],
  },
  // the train has passed when they arrive; snow falls on a carriage, the pass is gone, and the second lap wins it back
  loop: {
    pace: 24,
    title: [0.38, 0.44],
    problem: [0.5, 0.575],
    solution: [0.585, 0.603],
    steps: [[0.605, 0.63], [0.635, 0.65], [0.655, 0.672], [0.682, 0.712], [0.76, 0.81], [0.835, 0.862]],
    built: [0.885, 0.94],
    results: [0.96, 1],
  },
  // two orders want the same last box: one gets everything on its list, the other gets nothing
  stocklane: {
    pace: 22,
    title: [0, 0.08],
    problem: [0.14, 0.285],
    solution: [0.288, 0.305],
    steps: [[0.31, 0.34], [0.35, 0.42], [0.44, 0.74], [0.77, 0.84], [0.872, 0.93]],
    built: [0.955, 0.975],
    results: [0.985, 1],
  },
  // eight lamps on a bridge, a plank that breaks, a number in the stars
  credit: {
    pace: 24,
    title: [0, 0.05],
    problem: [0.1, 0.15],
    solution: [0.17, 0.23],
    // the first three stop where a lantern still shows its name: purpose, instalment rate, savings
    steps: [[0.25, 0.335], [0.35, 0.4], [0.42, 0.5], [0.52, 0.67], [0.7, 0.84]],
    built: [0.87, 0.9],
    results: [0.94, 1],
  },
};
