/** Turns a finished run into the numbers and words on the result screen. */
import type { GameState } from "./engine";

export type Grade = "S" | "A" | "B" | "C" | "D";

export interface RunSummary {
  score: number;
  grade: Grade;
  /** 0-100: how clean the clicking was. */
  aimPct: number;
  /** 0-100: how much of the minimap the player actually read. */
  awarenessPct: number;
  avgHitMs: number | null;
  avgCallMs: number | null;
  hits: number;
  targets: number;
  called: number;
  threats: number;
  flanked: number;
  baited: number;
  decoys: number;
  maxCombo: number;
  title: string;
  verdict: string;
}

export const GRADE_FLOORS: readonly [Grade, number][] = [
  ["S", 34000],
  ["A", 25000],
  ["B", 16000],
  ["C", 8000],
  ["D", 0],
];

export function gradeFor(score: number): Grade {
  for (const [g, floor] of GRADE_FLOORS) if (score >= floor) return g;
  return "D";
}

const pct = (n: number) => Math.round(Math.min(1, Math.max(0, n)) * 100);

export function summarize(s: GameState): RunSummary {
  const st = s.stats;
  const resolved = st.hits + st.expired;
  const aimPct = pct(st.hits / Math.max(1, resolved + st.missClicks));
  const badCalls = st.wrongCalls + st.falseCalls;
  const awarenessPct = st.threats === 0 ? 0 : pct((st.called - 0.5 * badCalls) / st.threats);
  const avg = (aimPct + awarenessPct) / 2;

  let title: string;
  let verdict: string;
  if (aimPct >= 80 && awarenessPct >= 80) {
    title = "SHOT-CALLER";
    verdict = "Clean aim and you never lost the map. That is the whole job.";
  } else if (aimPct >= 75 && awarenessPct < 60) {
    title = "TUNNEL VISION";
    verdict = `Sharp aim, but ${st.flanked} flank${st.flanked === 1 ? "" : "s"} walked in behind you. Glance at the map between shots.`;
  } else if (aimPct < 60 && awarenessPct >= 75) {
    title = "MAP WATCHER";
    verdict = "You read every ping, but the targets got away. Trust the glance and get back on the shot.";
  } else if (avg >= 65) {
    title = "ENTRY READY";
    verdict = "Solid on both jobs. Speed up the glance and the big scores open up.";
  } else if (avg >= 40) {
    title = "WARMING UP";
    verdict = "Two jobs at once is hard. Shoot, glance, shoot: find the rhythm.";
  } else {
    title = "FIRST DAY";
    verdict = "A threat diamond on the minimap means: click that gate. Go again!";
  }
  if (st.baited >= 2 && awarenessPct < 80) {
    verdict += ` Friendly pings are safe: you called ${st.baited} of them.`;
  }

  return {
    score: s.score,
    grade: gradeFor(s.score),
    aimPct,
    awarenessPct,
    avgHitMs: st.hits ? Math.round(st.hitTimeSum / st.hits) : null,
    avgCallMs: st.called ? Math.round(st.callTimeSum / st.called) : null,
    hits: st.hits,
    targets: resolved,
    called: st.called,
    threats: st.threats,
    flanked: st.flanked,
    baited: st.baited,
    decoys: st.decoys,
    maxCombo: s.maxCombo,
    title,
    verdict,
  };
}
