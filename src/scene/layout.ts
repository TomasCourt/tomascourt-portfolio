// Where things sit along the river, in metres of arc length (s) from the spring.
// Shared by the 3D scene and the HTML: every text card carries a data-s, and the camera
// reaches that point of the river when the card reaches the middle of the screen.

import { WATERFALLS } from "./river";

export const S = {
  hero: 0,
  origin: 110,
  path: 165,
  milestonesFrom: 215,
  milestonesTo: 545,
  docksIntro: 615,
  /** One village per company, oldest upstream, most recent downstream. */
  docks: [705, 880, 1055, 1235, 1400, 1565],
  howIWork: 1700,
  lanternsIntro: 1860,
  lanternsFrom: 1940,
  lanternsTo: 2330,
  cinemaIntro: 2400,
  screensFrom: 2475,
  screenStep: 95,
  away: 2665,
  mouth: 2790,
  lighthouse: 2735,
  end: 2930,
} as const;

/** River banks: +1 is the right bank looking downstream, -1 the left one. */
export const DOCK_SIDES = [1, -1, 1, -1, 1, -1] as const;
/** Bank of the i-th stop on the river: +1 right, -1 left. */
export const dockSide = (index: number) => DOCK_SIDES[index % DOCK_SIDES.length];

function spread(index: number, count: number, from: number, to: number) {
  if (count <= 1) return (from + to) / 2;
  return from + ((to - from) * index) / (count - 1);
}

/** Evenly spread through the ravines, but never right at a waterfall's edge. */
export const milestoneS = (index: number, count: number) => {
  const s = spread(index, count, S.milestonesFrom, S.milestonesTo);
  for (const wf of WATERFALLS) if (Math.abs(s - wf) < 15) return wf + 15;
  return s;
};
export const lanternS = (index: number, count: number) => spread(index, count, S.lanternsFrom, S.lanternsTo);
export const screenS = (index: number) => S.screensFrom + S.screenStep * index;
export const dockS = (index: number) => S.docks[index] ?? S.docks[S.docks.length - 1] + 250 * (index - S.docks.length + 1);
