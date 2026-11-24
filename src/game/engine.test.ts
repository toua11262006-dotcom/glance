import { describe, expect, it } from "vitest";
import { GATES, H, LAST_PING_AT, MAX_TARGETS, MINIMAP, PHASES, RUN_MS, SCORE, SPAWN_AREA, W, phaseIndexAt } from "./config";
import { click, createGame, drainFx, gateAt, gateCenter, multiplier, pendingThreat, update, type GameState } from "./engine";

/** Run until a condition holds (or the run ends). */
function runUntil(s: GameState, cond: (s: GameState) => boolean, step = 8) {
  let guard = 0;
  while (!cond(s) && !s.over && guard++ < 50_000) update(s, step);
  return s;
}

const otherGate = (g: number) => (g + 1) % GATES.length;

describe("run lifecycle", () => {
  it("ends at exactly 60 seconds and then ignores input", () => {
    const s = createGame(1);
    update(s, RUN_MS + 5000);
    expect(s.over).toBe(true);
    expect(s.t).toBe(RUN_MS);
    expect(s.targets).toHaveLength(0);
    const score = s.score;
    click(s, 800, 450);
    update(s, 1000);
    expect(s.score).toBe(score);
    expect(s.t).toBe(RUN_MS);
  });

  it("is deterministic for a seed and different across seeds", () => {
    const trace = (seed: number) => {
      const s = createGame(seed);
      update(s, 10_000);
      return JSON.stringify([s.targets, s.pings, s.stats]);
    };
    expect(trace(42)).toBe(trace(42));
    expect(trace(42)).not.toBe(trace(43));
  });

  it("gives the same result for one big step as for many small ones", () => {
    const a = createGame(7);
    const b = createGame(7);
    update(a, 30_000);
    for (let i = 0; i < 30_000 / 16; i++) update(b, 16);
    expect(a.stats).toEqual(b.stats);
    expect(a.score).toBe(b.score);
  });

  it("ignores clicks outside the arena and negative time steps", () => {
    const s = createGame(3);
    update(s, 1000);
    update(s, -500);
    expect(s.t).toBe(1000);
    click(s, -5, 100);
    click(s, W + 1, 100);
    click(s, 100, H + 1);
    expect(s.stats.missClicks).toBe(0);
  });
});

describe("targets", () => {
  it("spawn inside the play area, off the minimap, never more than the cap", () => {
    for (let seed = 1; seed <= 6; seed++) {
      const s = createGame(seed);
      while (!s.over) {
        update(s, 16);
        expect(s.targets.length).toBeLessThanOrEqual(MAX_TARGETS);
        for (const t of s.targets) {
          expect(t.x).toBeGreaterThanOrEqual(SPAWN_AREA.x);
          expect(t.x).toBeLessThanOrEqual(SPAWN_AREA.x + SPAWN_AREA.w);
          expect(t.y).toBeGreaterThanOrEqual(SPAWN_AREA.y);
          expect(t.y).toBeLessThanOrEqual(SPAWN_AREA.y + SPAWN_AREA.h);
          const onMap = t.x > MINIMAP.x && t.x < MINIMAP.x + MINIMAP.w && t.y > MINIMAP.y && t.y < MINIMAP.y + MINIMAP.h;
          expect(onMap).toBe(false);
          expect(gateAt(t.x, t.y)).toBe(-1);
        }
      }
    }
  });

  it("a hit scores more when it is faster, and builds combo", () => {
    const fast = createGame(5);
    runUntil(fast, (s) => s.targets.length > 0);
    const t1 = fast.targets[0];
    click(fast, t1.x, t1.y);

    const slow = createGame(5);
    runUntil(slow, (s) => s.targets.length > 0);
    const t2 = slow.targets[0];
    update(slow, 700);
    click(slow, t2.x, t2.y);

    expect(fast.stats.hits).toBe(1);
    expect(slow.stats.hits).toBe(1);
    expect(fast.score).toBeGreaterThan(slow.score);
    expect(fast.score).toBeLessThanOrEqual(SCORE.hitBase + SCORE.hitSpeed);
    expect(slow.score).toBeGreaterThanOrEqual(SCORE.hitBase);
    expect(fast.combo).toBe(1);
  });

  it("a click on empty floor costs points and breaks the combo", () => {
    const s = createGame(9);
    runUntil(s, (g) => g.targets.length > 0);
    const t = s.targets[0];
    click(s, t.x, t.y);
    const before = s.score;
    expect(s.combo).toBe(1);
    // Far from any target, away from gates and spawn clutter.
    const free = { x: 110, y: 480 };
    expect(s.targets.every((o) => Math.hypot(o.x - free.x, o.y - free.y) > o.r)).toBe(true);
    click(s, free.x, free.y);
    expect(s.stats.missClicks).toBe(1);
    expect(s.combo).toBe(0);
    expect(s.score).toBe(before + SCORE.missClick);
  });

  it("an ignored target expires and resets the combo", () => {
    const s = createGame(11);
    runUntil(s, (g) => g.targets.length > 0);
    const t = s.targets[0];
    click(s, t.x, t.y);
    expect(s.combo).toBe(1);
    runUntil(s, (g) => g.stats.expired > 0);
    expect(s.combo).toBe(0);
    expect(drainFx(s).some((f) => f.type === "expire")).toBe(true);
  });

  it("score never goes below zero", () => {
    const s = createGame(13);
    update(s, 500);
    for (let i = 0; i < 30; i++) click(s, 110, 480);
    expect(s.score).toBe(0);
    expect(drainFx(s).every((f) => f.points === 0 || f.type !== "miss")).toBe(true);
  });
});

describe("minimap pings", () => {
  it("the first ping is an assisted threat at 3 seconds", () => {
    const s = createGame(21);
    runUntil(s, (g) => g.pings.length > 0);
    expect(s.t).toBeGreaterThanOrEqual(3000);
    expect(s.t).toBeLessThan(3050);
    expect(s.pings[0].kind).toBe("threat");
    expect(s.pings[0].assisted).toBe(true);
    expect(s.pings[0].pending).toBe(true);
  });

  it("calling the right gate scores, faster is better", () => {
    const quick = createGame(22);
    runUntil(quick, (g) => !!pendingThreat(g));
    const c1 = gateCenter(pendingThreat(quick)!.gate);
    update(quick, 200);
    const b1 = quick.score;
    click(quick, c1.x, c1.y);

    const late = createGame(22);
    runUntil(late, (g) => !!pendingThreat(g));
    const c2 = gateCenter(pendingThreat(late)!.gate);
    update(late, 2000);
    const b2 = late.score;
    click(late, c2.x, c2.y);

    expect(quick.stats.called).toBe(1);
    expect(late.stats.called).toBe(1);
    expect(pendingThreat(quick)).toBeUndefined();
    expect(quick.score - b1).toBeGreaterThan(late.score - b2);
    expect(late.score - b2).toBeGreaterThanOrEqual(SCORE.callBase);
  });

  it("a threat nobody calls becomes a flank with a penalty", () => {
    const s = createGame(23);
    runUntil(s, (g) => g.targets.length > 0);
    // Bank some points first so the penalty is visible.
    for (let i = 0; i < 3; i++) {
      runUntil(s, (g) => g.targets.length > 0);
      click(s, s.targets[0].x, s.targets[0].y);
    }
    runUntil(s, (g) => !!pendingThreat(g));
    const before = s.score;
    drainFx(s);
    update(s, PHASES[0].windowMs + 20);
    expect(s.stats.flanked).toBe(1);
    expect(pendingThreat(s)).toBeUndefined();
    const fx = drainFx(s).find((f) => f.type === "flanked");
    expect(fx).toBeDefined();
    expect(before - s.score).toBeGreaterThanOrEqual(-SCORE.flanked - 600); // hits may land meanwhile
    expect(s.combo).toBe(0);
  });

  it("the wrong gate is penalised but the threat can still be called", () => {
    const s = createGame(24);
    runUntil(s, (g) => !!pendingThreat(g));
    const threat = pendingThreat(s)!;
    const wrong = gateCenter(otherGate(threat.gate));
    click(s, wrong.x, wrong.y);
    expect(s.stats.wrongCalls).toBe(1);
    expect(pendingThreat(s)).toBeDefined();
    const right = gateCenter(threat.gate);
    click(s, right.x, right.y);
    expect(s.stats.called).toBe(1);
  });

  it("clicking a gate with no threat is a false call", () => {
    const s = createGame(25);
    update(s, 1000);
    const c = gateCenter(0);
    click(s, c.x, c.y);
    expect(s.stats.falseCalls).toBe(1);
    expect(s.stats.baited).toBe(0);
  });

  it("calling a friendly decoy counts as baited; decoys never become flanks", () => {
    let seen = 0;
    for (let seed = 1; seed <= 60 && seen < 5; seed++) {
      const s = createGame(seed);
      // Answer every threat so only decoys are left unanswered.
      while (!s.over) {
        update(s, 16);
        const th = pendingThreat(s);
        if (th) {
          const c = gateCenter(th.gate);
          click(s, c.x, c.y);
        }
        const decoy = s.pings.find((p) => p.kind === "decoy" && s.t - p.bornAt < 100);
        if (decoy && s.stats.baited === 0) {
          expect(decoy.pending).toBe(false);
          const c = gateCenter(decoy.gate);
          click(s, c.x, c.y);
          expect(s.stats.baited).toBe(1);
          seen++;
        }
      }
      expect(s.stats.flanked).toBe(0);
      expect(s.stats.called).toBe(s.stats.threats);
    }
    expect(seen).toBe(5);
  });

  it("no decoys in the first phase, some later, never two threats at once", () => {
    let decoys = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const s = createGame(seed);
      while (!s.over) {
        update(s, 16);
        expect(s.pings.filter((p) => p.pending).length).toBeLessThanOrEqual(1);
        expect(s.pings.length).toBeLessThanOrEqual(6);
        if (phaseIndexAt(s.t) === 0) expect(s.stats.decoys).toBe(0);
      }
      decoys += s.stats.decoys;
      expect(s.stats.threats).toBeGreaterThanOrEqual(7);
      expect(s.stats.threats + s.stats.decoys).toBeLessThanOrEqual(20);
      // Every threat was resolved before the buzzer.
      expect(s.stats.flanked).toBe(s.stats.threats);
    }
    expect(decoys).toBeGreaterThan(20);
  });

  it("never pings the same gate twice in a row and stops before the end", () => {
    const s = createGame(31);
    let last = -1;
    let lastBorn = 0;
    const seen = new Set<number>();
    while (!s.over) {
      update(s, 16);
      for (const p of s.pings) {
        if (seen.has(p.id)) continue;
        seen.add(p.id);
        expect(p.gate).not.toBe(last);
        last = p.gate;
        lastBorn = p.bornAt;
      }
    }
    expect(lastBorn).toBeLessThanOrEqual(LAST_PING_AT + 16);
  });
});

describe("combo multiplier", () => {
  it("grows 5% per step and caps at 2x", () => {
    expect(multiplier(0)).toBe(1);
    expect(multiplier(10)).toBeCloseTo(1.5);
    expect(multiplier(20)).toBeCloseTo(2);
    expect(multiplier(500)).toBeCloseTo(2);
  });
});

describe("gates", () => {
  it("every gate centre maps back to its own gate", () => {
    GATES.forEach((_, i) => {
      const c = gateCenter(i);
      expect(gateAt(c.x, c.y)).toBe(i);
    });
    expect(gateAt(800, 450)).toBe(-1);
  });
});
