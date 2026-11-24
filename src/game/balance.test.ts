import { describe, expect, it } from "vitest";
import { BOT_AVERAGE, BOT_PRO, BOT_TUNNEL, playRun, type BotSkill } from "./bot";
import { createGame } from "./engine";
import { gradeFor, summarize } from "./summary";

function average(skill: BotSkill, runs = 40) {
  let score = 0;
  let aim = 0;
  let aware = 0;
  const titles = new Map<string, number>();
  for (let seed = 1; seed <= runs; seed++) {
    const sum = summarize(playRun(createGame(seed * 7919), skill));
    score += sum.score;
    aim += sum.aimPct;
    aware += sum.awarenessPct;
    titles.set(sum.title, (titles.get(sum.title) ?? 0) + 1);
  }
  const top = [...titles.entries()].sort((a, b) => b[1] - a[1])[0][0];
  return { score: score / runs, aim: aim / runs, aware: aware / runs, top };
}

describe("balance (bots play full runs)", () => {
  const pro = average(BOT_PRO);
  const avg = average(BOT_AVERAGE);
  const tunnel = average(BOT_TUNNEL);

  it("a near-perfect player earns an S and the top title", () => {
    expect(gradeFor(pro.score)).toBe("S");
    expect(pro.top).toBe("SHOT-CALLER");
  });

  it("an average player lands in the middle grades", () => {
    expect(["B", "C"]).toContain(gradeFor(avg.score));
    expect(avg.score).toBeLessThan(pro.score * 0.6);
  });

  it("pure aim with no map awareness is called out and capped below A", () => {
    expect(tunnel.top).toBe("TUNNEL VISION");
    expect(tunnel.aim).toBeGreaterThan(80);
    expect(tunnel.aware).toBeLessThan(30);
    expect(["B", "C"]).toContain(gradeFor(tunnel.score));
    expect(tunnel.score).toBeLessThan(pro.score * 0.7);
  });

  it("doing nothing scores zero and gets the beginner title", () => {
    const idle = createGame(99);
    while (!idle.over) {
      // no input at all
      playStep(idle);
    }
    const sum = summarize(idle);
    expect(sum.score).toBe(0);
    expect(sum.grade).toBe("D");
    expect(sum.title).toBe("FIRST DAY");
    expect(sum.avgHitMs).toBeNull();
    expect(sum.avgCallMs).toBeNull();
  });
});

import { update } from "./engine";
function playStep(s: ReturnType<typeof createGame>) {
  update(s, 16);
}

describe("sustained booth use", () => {
  it("300 back-to-back runs stay bounded and always finish", () => {
    for (let i = 0; i < 300; i++) {
      const s = playRun(createGame(1000 + i), i % 2 ? BOT_AVERAGE : BOT_PRO);
      expect(s.over).toBe(true);
      expect(s.targets.length).toBe(0);
      expect(s.pings.length).toBeLessThanOrEqual(6);
      expect(s.fx.length).toBeLessThan(400); // undrained fx of one run only
      expect(Number.isFinite(s.score)).toBe(true);
      expect(s.score).toBeGreaterThanOrEqual(0);
    }
  });
});

describe("summary", () => {
  it("percentages stay within 0-100 and counts add up", () => {
    for (let seed = 1; seed <= 25; seed++) {
      const s = playRun(createGame(seed), BOT_AVERAGE);
      const sum = summarize(s);
      expect(sum.aimPct).toBeGreaterThanOrEqual(0);
      expect(sum.aimPct).toBeLessThanOrEqual(100);
      expect(sum.awarenessPct).toBeGreaterThanOrEqual(0);
      expect(sum.awarenessPct).toBeLessThanOrEqual(100);
      expect(sum.called + sum.flanked).toBe(sum.threats);
      expect(sum.hits).toBeLessThanOrEqual(sum.targets);
      expect(sum.verdict.length).toBeGreaterThan(10);
    }
  });

  it("grade floors are ordered", () => {
    expect(gradeFor(0)).toBe("D");
    expect(gradeFor(8000)).toBe("C");
    expect(gradeFor(16000)).toBe("B");
    expect(gradeFor(25000)).toBe("A");
    expect(gradeFor(34000)).toBe("S");
    expect(gradeFor(999999)).toBe("S");
  });
});
