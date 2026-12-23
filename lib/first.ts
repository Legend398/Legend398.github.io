/**
 * The first picture of the film, photographed: `public/world/stills/name-*.webp`. It is on the page from the first moment, and the film takes over from it once it has loaded.
 * There is one for every shape of screen. The place is set up for the narrowest of that shape (`least`, width by height) and photographed on the widest (`most`, on a `screen` of that size).
 * All the others show the same picture with a little less at the sides, so the film and the photograph lie exactly on top of each other.
 * When the first place or the words on it change, `npm run pictures` takes them all again.
 */
export type Shape = {
  name: string;
  least: number;
  most: number;
  screen: readonly [width: number, height: number];
  /** Only for screens that are as low as a phone on its side, or as broad as a tablet. */
  only?: "low" | "broad";
};

/** From narrow to wide. A screen gets the first one that fits. */
export const FIRST: readonly Shape[] = [
  { name: "side", only: "low", least: 1.9, most: 3, screen: [1035, 345] },
  { name: "tablet", only: "broad", least: 0.72, most: 0.8, screen: [877, 1100] },
  { name: "49", least: 0.462, most: 0.505, screen: [412, 816] },
  { name: "53", least: 0.505, most: 0.545, screen: [400, 734] },
  { name: "56", least: 0.545, most: 0.585, screen: [390, 667] },
  { name: "60", least: 0.585, most: 0.625, screen: [390, 625] },
  { name: "66", least: 0.625, most: 0.8, screen: [455, 570] },
  { name: "82", least: 0.8, most: 0.95, screen: [900, 948] },
  { name: "105", least: 0.95, most: 1.2, screen: [1080, 901] },
  { name: "133", least: 1.2, most: 1.45, screen: [1131, 781] },
  { name: "160", least: 1.45, most: 1.7, screen: [1496, 881] },
  { name: "180", least: 1.7, most: 1.92, screen: [1536, 801] },
  { name: "204", least: 1.92, most: 2.2, screen: [1936, 881] },
  { name: "240", least: 2.2, most: 2.75, screen: [2530, 921] },
];

const LOW = 480, BROAD = 760, LYING = 1.25;

/** How the browser is asked which one it needs. */
export const mediaOf = ({ only, most }: Shape) => (only === "low" ? `(max-height: ${LOW}px) and (min-aspect-ratio: ${LYING * 100}/100)` : `${only ? `(min-width: ${BROAD}px) and ` : ""}(max-aspect-ratio: ${Math.round(most * 1000)}/1000)`);
/** The one it has taken. The film asks in the same way, because the browser counts a scroll bar as a part of the screen. */
export const shapeHere = (): Shape => FIRST.find((shape) => matchMedia(mediaOf(shape)).matches) ?? FIRST[FIRST.length - 1];

/** Upright screens and small ones show this much more of it, below the edge, once the browser has put its toolbars away. */
export const BELOW = 1.16;
