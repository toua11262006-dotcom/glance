/**
 * The whole game, with no DOM and no clock of its own.
 * Feed it elapsed milliseconds and clicks; it is fully deterministic for a
 * given seed, which is what makes it testable and lets a bot play it.
 */
import {
  BAIT_MEMORY_MS,
  FIRST_PING_AT,
  GATES,
  H,
  LAST_PING_AT,
  MAX_TARGETS,
  MINIMAP,
  PHASES,
  RUN_MS,
  SCORE,
  SPAWN_AREA,
  W,
  phaseIndexAt,
  type Rect,
} from "./config";
import { createRng, type Rng } from "./rng";

export interface Target {
  id: number;
  x: number;
  y: number;
  r: number;
  bornAt: number;
  life: number;
}

export interface Ping {
  id: number;
  gate: number;
  kind: "threat" | "decoy";
  bornAt: number;
  flashMs: number;
  windowMs: number;
  /** The very first ping also lights the real gate, as a built-in tutorial. */
  assisted: boolean;
  /** Threats stay pending until called or until the window runs out. */
  pending: boolean;
}

export type FxType = "hit" | "miss" | "expire" | "called" | "flanked" | "wrong" | "ping";

/** Things the renderer and the sound engine react to. Drained every frame. */
export interface Fx {
  type: FxType;
  t: number;
  x: number;
  y: number;
  points: number;
  gate?: number;
}

export interface Stats {
  targetsSpawned: number;
  hits: number;
  expired: number;
  missClicks: number;
  hitTimeSum: number;
  threats: number;
  called: number;
  flanked: number;
  wrongCalls: number;
  falseCalls: number;
  decoys: number;
  baited: number;
  callTimeSum: number;
}

export interface GameState {
  seed: number;
  rng: Rng;
  t: number;
  over: boolean;
  score: number;
  combo: number;
  maxCombo: number;
  targets: Target[];
  pings: Ping[];
  fx: Fx[];
  stats: Stats;
  nextTargetAt: number;
  nextPingAt: number;
  lastPingGate: number;
  nextId: number;
}

export function createGame(seed: number): GameState {
  return {
    seed,
    rng: createRng(seed),
    t: 0,
    over: false,
    score: 0,
    combo: 0,
    maxCombo: 0,
    targets: [],
    pings: [],
    fx: [],
    stats: {
      targetsSpawned: 0,
      hits: 0,
      expired: 0,
      missClicks: 0,
      hitTimeSum: 0,
      threats: 0,
      called: 0,
      flanked: 0,
      wrongCalls: 0,
      falseCalls: 0,
      decoys: 0,
      baited: 0,
      callTimeSum: 0,
    },
    nextTargetAt: 600,
    nextPingAt: FIRST_PING_AT,
    lastPingGate: -1,
    nextId: 1,
  };
}

export function multiplier(combo: number): number {
  return 1 + Math.min(combo, SCORE.comboCap) * SCORE.comboStep;
}

export function pendingThreat(s: GameState): Ping | undefined {
  return s.pings.find((p) => p.pending);
}

export function gateCenter(i: number): { x: number; y: number } {
  const g = GATES[i];
  return { x: g.x + g.w / 2, y: g.y + g.h / 2 };
}

const inRect = (r: Rect, x: number, y: number, pad = 0) =>
  x >= r.x - pad && x <= r.x + r.w + pad && y >= r.y - pad && y <= r.y + r.h + pad;

/** Gates get a little extra reach inward so a fast flick still lands. */
export function gateAt(x: number, y: number): number {
  for (let i = 0; i < GATES.length; i++) if (inRect(GATES[i], x, y, 14)) return i;
  return -1;
}

function addScore(s: GameState, points: number): number {
  const before = s.score;
  const applied = points > 0 ? Math.round(points * multiplier(s.combo)) : points;
  s.score = Math.max(0, s.score + applied);
  return s.score - before;
}

function success(s: GameState) {
  s.combo++;
  if (s.combo > s.maxCombo) s.maxCombo = s.combo;
}

function spawnTarget(s: GameState) {
  const ph = PHASES[phaseIndexAt(s.t)];
  const r = ph.targetRadius;
  for (let attempt = 0; attempt < 24; attempt++) {
    const x = s.rng.range(SPAWN_AREA.x, SPAWN_AREA.x + SPAWN_AREA.w);
    const y = s.rng.range(SPAWN_AREA.y, SPAWN_AREA.y + SPAWN_AREA.h);
    if (inRect(MINIMAP, x, y, r + 40)) continue;
    if (s.targets.some((o) => Math.hypot(o.x - x, o.y - y) < (o.r + r) * 1.6)) continue;
    s.targets.push({ id: s.nextId++, x, y, r, bornAt: s.t, life: ph.targetLife });
    s.stats.targetsSpawned++;
    return;
  }
}

function spawnPing(s: GameState) {
  const ph = PHASES[phaseIndexAt(s.t)];
  let gate: number;
  if (s.lastPingGate < 0) gate = s.rng.int(GATES.length);
  else {
    // Never the same gate twice running.
    gate = s.rng.int(GATES.length - 1);
    if (gate >= s.lastPingGate) gate++;
  }
  const first = s.stats.threats === 0 && s.stats.decoys === 0;
  const decoy = !first && s.rng.next() < ph.decoyChance;
  s.pings.push({
    id: s.nextId++,
    gate,
    kind: decoy ? "decoy" : "threat",
    bornAt: s.t,
    flashMs: ph.flashMs,
    windowMs: ph.windowMs,
    assisted: first,
    pending: !decoy,
  });
  if (decoy) s.stats.decoys++;
  else s.stats.threats++;
  s.lastPingGate = gate;
  const c = gateCenter(gate);
  s.fx.push({ type: "ping", t: s.t, x: c.x, y: c.y, points: 0, gate });
  s.nextPingAt = s.t + s.rng.range(ph.pingGap[0], ph.pingGap[1]);
}

/** Advance the simulation. Large steps are split so nothing is skipped. */
export function update(s: GameState, dtMs: number): void {
  let left = Math.max(0, dtMs);
  while (left > 0 && !s.over) {
    const step = Math.min(left, 16);
    left -= step;
    tick(s, step);
  }
}

function tick(s: GameState, dt: number) {
  s.t += dt;
  if (s.t >= RUN_MS) {
    s.t = RUN_MS;
    s.over = true;
    s.targets.length = 0;
    return;
  }

  // Targets that ran out of time.
  for (let i = s.targets.length - 1; i >= 0; i--) {
    const tg = s.targets[i];
    if (s.t - tg.bornAt >= tg.life) {
      s.targets.splice(i, 1);
      s.stats.expired++;
      s.combo = 0;
      s.fx.push({ type: "expire", t: s.t, x: tg.x, y: tg.y, points: 0 });
    }
  }

  // Threats nobody called: the flank lands.
  for (const p of s.pings) {
    if (p.pending && s.t - p.bornAt >= p.windowMs) {
      p.pending = false;
      s.stats.flanked++;
      s.combo = 0;
      const c = gateCenter(p.gate);
      const pts = addScore(s, SCORE.flanked);
      s.fx.push({ type: "flanked", t: s.t, x: c.x, y: c.y, points: pts, gate: p.gate });
    }
  }
  // Keep only pings that can still matter; the list never grows.
  if (s.pings.length > 4) {
    s.pings = s.pings.filter((p) => p.pending || s.t - p.bornAt < BAIT_MEMORY_MS + 1000);
  }

  if (s.t >= s.nextTargetAt) {
    if (s.targets.length < MAX_TARGETS) spawnTarget(s);
    s.nextTargetAt = s.t + PHASES[phaseIndexAt(s.t)].targetEvery;
  }
  if (s.t >= s.nextPingAt && s.t <= LAST_PING_AT && !pendingThreat(s)) spawnPing(s);
}

/** A click or tap at logical arena coordinates. */
export function click(s: GameState, x: number, y: number): void {
  if (s.over || s.t <= 0) return;
  if (x < 0 || y < 0 || x > W || y > H) return;

  const g = gateAt(x, y);
  if (g >= 0) {
    const c = gateCenter(g);
    const threat = pendingThreat(s);
    if (threat && threat.gate === g) {
      threat.pending = false;
      const dt = s.t - threat.bornAt;
      const speed = 1 - Math.min(1, dt / threat.windowMs);
      const pts = addScore(s, SCORE.callBase + SCORE.callSpeed * speed);
      s.stats.called++;
      s.stats.callTimeSum += dt;
      success(s);
      s.fx.push({ type: "called", t: s.t, x: c.x, y: c.y, points: pts, gate: g });
      return;
    }
    if (threat) s.stats.wrongCalls++;
    else {
      s.stats.falseCalls++;
      const baited = s.pings.some(
        (p) => p.kind === "decoy" && p.gate === g && s.t - p.bornAt <= BAIT_MEMORY_MS,
      );
      if (baited) s.stats.baited++;
    }
    s.combo = 0;
    const pts = addScore(s, SCORE.wrongCall);
    s.fx.push({ type: "wrong", t: s.t, x: c.x, y: c.y, points: pts, gate: g });
    return;
  }

  let best = -1;
  let bestD = Infinity;
  for (let i = 0; i < s.targets.length; i++) {
    const tg = s.targets[i];
    const d = Math.hypot(tg.x - x, tg.y - y);
    if (d <= tg.r && d < bestD) {
      best = i;
      bestD = d;
    }
  }
  if (best >= 0) {
    const tg = s.targets[best];
    s.targets.splice(best, 1);
    const dt = s.t - tg.bornAt;
    const speed = 1 - Math.min(1, dt / tg.life);
    const pts = addScore(s, SCORE.hitBase + SCORE.hitSpeed * speed);
    s.stats.hits++;
    s.stats.hitTimeSum += dt;
    success(s);
    s.fx.push({ type: "hit", t: s.t, x: tg.x, y: tg.y, points: pts });
    return;
  }

  s.stats.missClicks++;
  s.combo = 0;
  const pts = addScore(s, SCORE.missClick);
  s.fx.push({ type: "miss", t: s.t, x, y, points: pts });
}

/** Hand the pending effects to the caller and clear the queue. */
export function drainFx(s: GameState): Fx[] {
  if (s.fx.length === 0) return [];
  const out = s.fx;
  s.fx = [];
  return out;
}
