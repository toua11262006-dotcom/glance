/**
 * A scripted player. It drives the attract-mode demo on the title screen and
 * lets the tests play thousands of full runs to check balance and stability.
 */
import { click, gateCenter, pendingThreat, update, type GameState } from "./engine";
import { createRng, type Rng } from "./rng";

export interface BotSkill {
  /** Milliseconds before it shoots a target it has seen. */
  aimDelay: number;
  /** Chance a shot lands on the target. */
  accuracy: number;
  /** Chance it notices a minimap ping at all. */
  glanceRate: number;
  /** Milliseconds from ping to gate call. */
  callDelay: number;
  /** Chance it wrongly calls a friendly decoy. */
  baitRate: number;
}

export const BOT_PRO: BotSkill = { aimDelay: 330, accuracy: 0.97, glanceRate: 0.97, callDelay: 650, baitRate: 0 };
export const BOT_AVERAGE: BotSkill = { aimDelay: 620, accuracy: 0.85, glanceRate: 0.6, callDelay: 1300, baitRate: 0.3 };
export const BOT_TUNNEL: BotSkill = { aimDelay: 420, accuracy: 0.93, glanceRate: 0.1, callDelay: 1500, baitRate: 0 };

export interface Bot {
  /** Where the bot last clicked; the demo draws a cursor gliding there. */
  cursor: { x: number; y: number };
  step(s: GameState): void;
}

export function createBot(skill: BotSkill, seed: number): Bot {
  const rng: Rng = createRng(seed ^ 0x9e3779b9);
  const noticed = new Map<number, boolean>();
  let busyUntil = 0;
  const cursor = { x: 800, y: 450 };

  const act = (s: GameState, x: number, y: number) => {
    cursor.x = x;
    cursor.y = y;
    click(s, x, y);
    busyUntil = s.t + 140;
  };

  return {
    cursor,
    step(s) {
      if (s.over || s.t < busyUntil) return;
      if (noticed.size > 32) noticed.clear();

      for (const p of s.pings) {
        if (noticed.has(p.id)) continue;
        const rate = p.kind === "threat" ? skill.glanceRate : skill.baitRate;
        noticed.set(p.id, rng.next() < rate);
      }

      const threat = pendingThreat(s);
      if (threat && noticed.get(threat.id) && s.t - threat.bornAt >= skill.callDelay) {
        const c = gateCenter(threat.gate);
        act(s, c.x, c.y);
        return;
      }
      const bait = s.pings.find(
        (p) => p.kind === "decoy" && noticed.get(p.id) && s.t - p.bornAt >= skill.callDelay,
      );
      if (bait && !threat) {
        noticed.set(bait.id, false);
        const c = gateCenter(bait.gate);
        act(s, c.x, c.y);
        return;
      }

      const tg = s.targets.find((t) => s.t - t.bornAt >= skill.aimDelay);
      if (tg) {
        if (rng.next() < skill.accuracy) act(s, tg.x, tg.y);
        else act(s, tg.x + tg.r * 1.5, tg.y + tg.r * 1.2);
      }
    },
  };
}

/** Play a complete run headlessly. */
export function playRun(s: GameState, skill: BotSkill, stepMs = 16): GameState {
  const bot = createBot(skill, s.seed);
  let guard = 0;
  while (!s.over && guard++ < 100_000) {
    bot.step(s);
    update(s, stepMs);
  }
  return s;
}
