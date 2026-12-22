import type { Stage, StageId } from "../types";

/** Places load on demand, so nobody downloads the storm to read the first screen. */
export const STAGES: Partial<Record<StageId, () => Promise<Stage>>> = {
  name: () => import("./name").then((m) => m.createNameStage()),
  dvindex: () => import("./dvindex").then((m) => m.createDvindexStage()),
  loop: () => import("./loop").then((m) => m.createLoopStage()),
  stocklane: () => import("./stocklane").then((m) => m.createStocklaneStage()),
  credit: () => import("./credit").then((m) => m.createCreditStage()),
  storm: () => import("./storm").then((m) => m.createStormStage()),
  window: () => import("./window").then((m) => m.createWindowStage()),
  room: () => import("./room").then((m) => m.createRoomStage()),
  dawn: () => import("./dawn").then((m) => m.createDawnStage()),
  lost: () => import("./lost").then((m) => m.createLostStage()),
};
