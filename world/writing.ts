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
    "billing history": { box: [0, 0, 0.93776, 0.35242], line: [0.22187, 0.67344, 12.7195], letters: [-0.002, 1.15, 1.611, 2.072, 2.543, 3.004, 4.117, 5.174, 5.593, 6.706, 7.166, 8.125, 8.955, 10.047, 10.835, 11.878] },
    "product usage": { box: [0, 0.35242, 1, 0.69824], line: [0.20541, 0.66561, 13.5638], letters: [-0.001, 1.15, 1.938, 3.029, 4.18, 5.294, 6.246, 7.098, 7.516, 8.63, 9.589, 10.63, 11.683, 12.724] },
    "DVIndex": { box: [0, 0.69824, 0.60102, 1], line: [0.2354, 0.76277, 8.1523], letters: [-0.001, 1.282, 2.471, 2.97, 4.083, 5.235, 6.287, 7.307] },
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
    "founding team": { box: [0, 0, 0.83431, 0.10702], line: [0.22187, 0.67344, 13.7299], letters: [-0.001, 0.766, 1.861, 2.974, 4.087, 5.239, 5.699, 6.813, 7.87, 8.288, 9.122, 10.159, 11.198, 12.895] },
    "Next.js": { box: [0, 0.10702, 0.42557, 0.21271], line: [0.21994, 0.67722, 7.0034], letters: [-0.001, 1.328, 2.376, 3.397, 4.23, 4.695, 5.199, 6.159] },
    "computer science": { box: [0, 0.21271, 1, 0.31773], line: [0.22611, 0.68631, 16.4564], letters: [-0.001, 0.951, 2.045, 3.743, 4.894, 6.008, 6.849, 7.886, 8.674, 9.092, 10.052, 11.0, 11.461, 12.513, 13.626, 14.578, 15.618] },
    "TypeScript": { box: [0, 0.31773, 0.64087, 0.42274], line: [0.22611, 0.68631, 10.5465], letters: [-0.001, 1.173, 2.177, 3.328, 4.38, 5.522, 6.474, 7.262, 7.723, 8.874, 9.706] },
    "Python": { box: [0, 0.42274, 0.44155, 0.52575], line: [0.20942, 0.67857, 7.2665], letters: [-0.001, 1.196, 2.245, 3.098, 4.212, 5.318, 6.432] },
    "MySQL": { box: [0.44155, 0.42274, 0.86375, 0.52575], line: [0.20942, 0.67857, 6.9482], letters: [-0.001, 1.559, 2.579, 3.721, 5.052, 6.11] },
    "open to roles": { box: [0, 0.52575, 0.75189, 0.62876], line: [0.20779, 0.67695, 12.3736], letters: [-0.001, 1.105, 2.257, 3.309, 4.422, 4.84, 5.673, 6.765, 7.184, 7.972, 9.062, 9.523, 10.575, 11.538] },
    "SQLite": { box: [0, 0.62876, 0.40706, 0.72375], line: [0.25, 0.7588, 6.6990], letters: [-0.001, 1.141, 2.471, 3.529, 3.99, 4.823, 5.86] },
    "Streamlit": { box: [0.40706, 0.62876, 0.96131, 0.72241], line: [0.25357, 0.76964, 9.1211], letters: [-0.001, 1.141, 1.962, 2.751, 3.786, 4.825, 6.523, 6.984, 7.445, 8.278] },
    "SQL Server": { box: [0, 0.72375, 0.64508, 0.81672], line: [0.23201, 0.7518, 10.6158], letters: [-0.001, 1.141, 2.471, 3.529, 3.948, 5.09, 6.142, 6.93, 7.972, 8.993, 9.781] },
    "Enlab": { box: [0.64508, 0.72375, 0.99495, 0.81538], line: [0.2354, 0.76277, 5.7578], letters: [-0.001, 1.153, 2.266, 2.727, 3.768, 4.92] },
    "2026": { box: [0, 0.81672, 0.31791, 0.90836], line: [0.23358, 0.76095, 5.2318], letters: [-0.001, 1.021, 2.229, 3.238, 4.397] },
    "B.Tech": { box: [0.31791, 0.81672, 0.71405, 0.90836], line: [0.2354, 0.76277, 6.5191], letters: [-0.001, 1.255, 1.696, 2.711, 3.622, 4.573, 5.686] },
    "C++": { box: [0.71405, 0.81672, 0.96047, 0.90836], line: [0.23358, 0.76095, 4.0554], letters: [-0.001, 1.149, 2.186, 3.223] },
    "C": { box: [0, 0.90836, 0.12111, 1], line: [0.23358, 0.76095, 1.9931], letters: [-0.001, 1.149] },
    "React": { box: [0.12111, 0.90836, 0.48192, 0.99866], line: [0.22222, 0.75741, 5.9377], letters: [-0.001, 1.231, 2.256, 3.295, 4.245, 5.097] },
    "Java": { box: [0.48192, 0.90836, 0.76955, 0.99799], line: [0.22388, 0.76306, 4.7336], letters: [-0.001, 0.862, 1.88, 2.879, 3.891] },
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
