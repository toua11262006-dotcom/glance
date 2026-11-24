/**
 * All tuning lives here. The arena uses a fixed 1600x900 logical space;
 * the renderer scales it to whatever screen the booth has.
 */
export const W = 1600;
export const H = 900;

/** One play session. Short on purpose: the booth line has to keep moving. */
export const RUN_MS = 60_000;
export const COUNTDOWN_MS = 3_000;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The minimap is a scaled copy of the arena, parked in the top-left corner. */
export const MINIMAP: Rect = { x: 28, y: 28, w: 288, h: 162 };

export interface Gate extends Rect {
  label: string;
}

const T = 60; // gate thickness
/** Six entrances around the arena edge, lettered clockwise. */
export const GATES: readonly Gate[] = [
  { label: "A", x: W - T, y: 240, w: T, h: 180 },
  { label: "B", x: W - T, y: 570, w: T, h: 180 },
  { label: "C", x: 1030, y: H - T, w: 180, h: T },
  { label: "D", x: 390, y: H - T, w: 180, h: T },
  { label: "E", x: 0, y: 570, w: T, h: 180 },
  { label: "F", x: 0, y: 240, w: T, h: 180 },
];

/** Targets only spawn inside this box, clear of the gates and the HUD. */
export const SPAWN_AREA: Rect = { x: 170, y: 130, w: W - 340, h: H - 290 };
export const MAX_TARGETS = 3;

export interface Phase {
  /** Milliseconds between target spawns. */
  targetEvery: number;
  /** How long a target stays before it expires. */
  targetLife: number;
  targetRadius: number;
  /** Random gap between minimap pings, [min, max]. */
  pingGap: readonly [number, number];
  /** How long the ping is visible on the minimap. */
  flashMs: number;
  /** How long the player has to call the gate, measured from the ping. */
  windowMs: number;
  /** Chance that a ping is a friendly decoy that must be ignored. */
  decoyChance: number;
}

/** The run ramps through three 20-second phases. */
export const PHASES: readonly Phase[] = [
  { targetEvery: 820, targetLife: 1500, targetRadius: 36, pingGap: [4200, 5600], flashMs: 900, windowMs: 2600, decoyChance: 0 },
  { targetEvery: 640, targetLife: 1200, targetRadius: 31, pingGap: [3400, 4800], flashMs: 650, windowMs: 2300, decoyChance: 0.25 },
  { targetEvery: 500, targetLife: 950, targetRadius: 27, pingGap: [2700, 3900], flashMs: 450, windowMs: 2000, decoyChance: 0.33 },
];
export const PHASE_MS = RUN_MS / PHASES.length;

export const FIRST_PING_AT = 3000;
/** No ping starts this late, so every threat can still be answered. */
export const LAST_PING_AT = RUN_MS - 2800;
/** A false call on a gate this soon after a decoy counts as "baited". */
export const BAIT_MEMORY_MS = 2500;

export const SCORE = {
  hitBase: 100,
  hitSpeed: 100,
  missClick: -25,
  callBase: 600,
  callSpeed: 400,
  flanked: -500,
  wrongCall: -150,
  comboStep: 0.05,
  comboCap: 20,
} as const;

export function phaseIndexAt(t: number): number {
  return Math.min(PHASES.length - 1, Math.max(0, Math.floor(t / PHASE_MS)));
}
