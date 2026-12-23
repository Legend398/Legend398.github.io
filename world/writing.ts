import * as THREE from "three";

/**
 * Words written into the world: melted into snow, set in ice, strung between stars, burnt into wood.
 * Each sheet in `public/world/words-*.webp` holds distances to the letters instead of the letters themselves,
 * so the same picture can be carved, lit from inside or scattered, at any size.
 */
export type Phrase = {
  /** Where the phrase sits on its sheet: left, top, right, bottom, 0 to 1. */
  box: readonly [number, number, number, number];
  /** Top of the capitals and the baseline as shares of the box, and the width of the box in capital heights. */
  line: readonly [number, number, number];
  /** Where every letter starts, and where the last one ends, in capital heights from the start of the text. */
  letters: readonly number[];
};

export const WRITING = {
  dvindex: {
    "PostgreSQL": { box: [0, 0, 0.79883, 0.18108], line: [0.20541, 0.66561, 11.3216], letters: [-0.002, 1.196, 2.287, 3.246, 4.076, 5.125, 5.913, 6.949, 8.091, 9.422, 10.48] },
    "MongoDB": { box: [0, 0.18108, 0.65625, 0.35986], line: [0.19355, 0.65968, 9.301], letters: [-0.001, 1.559, 2.657, 3.771, 4.828, 5.924, 7.205, 8.462] },
    "SQLite": { box: [0, 0.35986, 0.47266, 0.52364], line: [0.25, 0.7588, 6.699], letters: [-0.001, 1.141, 2.471, 3.529, 3.99, 4.823, 5.86] },
    "Snowflake": { box: [0, 0.52364, 0.70996, 0.68397], line: [0.2464, 0.76619, 10.0622], letters: [-0.001, 1.141, 2.254, 3.361, 4.867, 5.666, 6.127, 7.168, 8.233, 9.217] },
    "DVIndex": { box: [0, 0.68397, 0.5752, 0.84198], line: [0.2354, 0.76277, 8.1523], letters: [-0.001, 1.282, 2.471, 2.97, 4.083, 5.235, 6.287, 7.307] },
    "DuckDB": { box: [0, 0.84198, 0.5498, 1], line: [0.2354, 0.76277, 7.7924], letters: [-0.001, 1.282, 2.396, 3.348, 4.413, 5.696, 6.952] },
  },
  loop: {
    "Loop Engineering": { box: [0, 0, 1, 0.33755], line: [0.22187, 0.67344, 16.0689], letters: [-0.001, 1.057, 2.131, 3.237, 4.389, 4.807, 5.961, 7.075, 8.132, 8.592, 9.705, 10.757, 11.808, 12.596, 13.056, 14.169, 15.227] },
    "a file changed": { box: [0, 0.33755, 0.80448, 0.67511], line: [0.22187, 0.67344, 12.9271], letters: [-0.001, 1.039, 1.458, 2.225, 2.685, 3.147, 4.199, 4.617, 5.569, 6.682, 7.723, 8.836, 9.894, 10.935, 12.087] },
    "tests passed": { box: [0, 0.67511, 0.75797, 1], line: [0.20942, 0.67857, 12.1801], letters: [-0.001, 0.832, 1.869, 2.833, 3.662, 4.627, 5.045, 6.197, 7.234, 8.19, 9.145, 10.194, 11.346] },
  },
  stocklane: {
    "available 0": { box: [0, 0, 1, 0.33816], line: [0.25357, 0.76964, 10.1593], letters: [-0.001, 1.041, 2.04, 3.052, 3.512, 3.974, 5.015, 6.167, 6.628, 7.68, 8.098, 9.322] },
    "on hand 1": { box: [0, 0.33816, 0.88692, 0.66908], line: [0.23540, 0.76277, 9.0104], letters: [-0.001, 1.106, 2.22, 2.638, 3.752, 4.792, 5.906, 7.058, 7.476, 8.174] },
    "reserved 1": { box: [0, 0.66908, 0.96458, 1], line: [0.23540, 0.76277, 9.7993], letters: [-0.001, 0.788, 1.824, 2.787, 3.836, 4.624, 5.666, 6.687, 7.839, 8.257, 8.955] },
  },
  credit: {
    "look again": { box: [0, 0, 0.68359, 0.35242], line: [0.22187, 0.67344, 9.6884], letters: [-0.001, 0.46, 1.566, 2.673, 3.738, 4.156, 5.197, 6.249, 7.274, 7.735, 8.848] },
    "Explorer": { box: [0, 0.35242, 0.59082, 0.69163], line: [0.20779, 0.67695, 8.3736], letters: [-0.001, 1.153, 2.203, 3.355, 3.816, 4.923, 5.711, 6.746, 7.534] },
    "Credit Risk": { box: [0, 0.69163, 0.73242, 1], line: [0.25357, 0.76964, 10.3806], letters: [-0.001, 1.149, 1.93, 2.966, 4.118, 4.578, 5.411, 5.83, 7.062, 7.523, 8.482, 9.547] },
    "72": { box: [0.73242, 0.69163, 0.93457, 0.98678], line: [0.23694, 0.77612, 2.8651], letters: [-0.001, 1.012, 2.03] },
  },
  room: {
    "founding team": { box: [0, 0, 0.83431, 0.08904], line: [0.22187, 0.67344, 13.7299], letters: [-0.001, 0.766, 1.861, 2.974, 4.088, 5.24, 5.7, 6.813, 7.871, 8.289, 9.122, 10.159, 11.198, 12.897] },
    "LangChain": { box: [0, 0.08904, 0.60639, 0.17807], line: [0.22187, 0.67344, 9.9791], letters: [-0.001, 1.057, 2.094, 3.207, 4.264, 5.421, 6.527, 7.568, 8.029, 9.143] },
    "computer science": { box: [0, 0.17807, 1, 0.26544], line: [0.22611, 0.68631, 16.4564], letters: [-0.001, 0.951, 2.046, 3.743, 4.895, 6.008, 6.849, 7.886, 8.674, 9.092, 10.052, 11.001, 11.461, 12.513, 13.626, 14.578, 15.619] },
    "TypeScript": { box: [0, 0.26544, 0.64087, 0.35281], line: [0.22611, 0.68631, 10.5465], letters: [-0.001, 1.173, 2.177, 3.329, 4.381, 5.523, 6.475, 7.263, 7.723, 8.875, 9.707] },
    "PostgreSQL": { box: [0, 0.35281, 0.68797, 0.44018], line: [0.20541, 0.66561, 11.3216], letters: [-0.001, 1.196, 2.287, 3.247, 4.077, 5.126, 5.914, 6.949, 8.092, 9.422, 10.481] },
    "Python": { box: [0, 0.44018, 0.44155, 0.52588], line: [0.20942, 0.67857, 7.2665], letters: [-0.001, 1.196, 2.245, 3.099, 4.212, 5.319, 6.433] },
    "open to roles": { box: [0, 0.52588, 0.75189, 0.61157], line: [0.20779, 0.67695, 12.3736], letters: [-0.001, 1.105, 2.257, 3.309, 4.422, 4.841, 5.674, 6.766, 7.184, 7.972, 9.062, 9.524, 10.575, 11.54] },
    "NumPy": { box: [0, 0.61157, 0.43902, 0.69616], line: [0.19737, 0.6727, 7.2249], letters: [-0.001, 1.329, 2.442, 4.14, 5.337, 6.387] },
    "SQL": { box: [0.43902, 0.61157, 0.70479, 0.68893], line: [0.23201, 0.7518, 4.3737], letters: [-0.001, 1.141, 2.472, 3.531] },
    "Enlab": { box: [0, 0.69616, 0.34987, 0.7724], line: [0.2354, 0.76277, 5.7578], letters: [-0.001, 1.153, 2.266, 2.728, 3.768, 4.921] },
    "2026": { box: [0.34987, 0.69616, 0.66779, 0.7724], line: [0.23358, 0.76095, 5.2318], letters: [-0.001, 1.021, 2.23, 3.239, 4.399] },
    "B.Tech": { box: [0, 0.7724, 0.39613, 0.84864], line: [0.2354, 0.76277, 6.5191], letters: [-0.001, 1.255, 1.697, 2.712, 3.623, 4.573, 5.688] },
    "Pandas": { box: [0.39613, 0.7724, 0.8402, 0.84864], line: [0.2354, 0.76277, 7.308], letters: [-0.001, 1.196, 2.208, 3.321, 4.473, 5.514, 6.471] },
    "XGBoost": { box: [0, 0.84864, 0.52145, 0.92487], line: [0.23358, 0.76095, 8.5814], letters: [-0.001, 1.244, 2.478, 3.735, 4.841, 5.948, 6.907, 7.738] },
    "DuckDB": { box: [0.52145, 0.84864, 0.99495, 0.92487], line: [0.2354, 0.76277, 7.7924], letters: [-0.001, 1.283, 2.396, 3.348, 4.413, 5.697, 6.954] },
    "React": { box: [0, 0.92487, 0.36081, 1], line: [0.22222, 0.75741, 5.9377], letters: [-0.001, 1.232, 2.257, 3.295, 4.245, 5.098] },
  },
  storm: {
    "404": { box: [0, 0, 1, 1], line: [0.23358, 0.76095, 4.3460], letters: [-0.001, 1.142, 2.366, 3.51] },
  },
} as const satisfies Record<string, Record<string, Phrase>>;

type Sheet = keyof typeof WRITING;

/** Everything a shader needs to write one phrase, and its length in capital heights. */
export function phrase<S extends Sheet>(sheet: S, text: keyof (typeof WRITING)[S] & string) {
  const { box, line, letters } = (WRITING[sheet] as Record<string, Phrase>)[text];
  return { box: new THREE.Vector4(...box), line: new THREE.Vector3(...line), letters, length: letters[letters.length - 1] };
}

/**
 * `ink(words, box, line, p)`: distance to the edge of the letters in capital heights, above 0 inside them, never beyond ±0.41.
 * `p` is measured in capital heights from the start of the baseline: x along the text, y up. Capitals reach from 0 to 1.
 */
export const INK = /* glsl */ `
float ink(sampler2D words, vec4 box, vec3 line, vec2 p) {
  vec2 q = vec2((p.x + .41667) / line.z, line.y - p.y * (line.y - line.x));
  if (q.x < 0. || q.x > 1. || q.y < 0. || q.y > 1.) return -.41;
  return (textureLod(words, mix(box.xy, box.zw, q), 0.).r - .5) * .8333;
}
`;
