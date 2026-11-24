import { describe, expect, it } from "vitest";
import {
  ANON_NAME,
  MAX_ENTRIES,
  STORAGE_KEY,
  addScore,
  clearScores,
  loadScores,
  prune,
  rankOf,
  sanitizeName,
  startOfDay,
  toCsv,
  topScores,
  type KeyValueStore,
  type ScoreEntry,
} from "./leaderboard";

function fakeStore(initial: Record<string, string> = {}): KeyValueStore & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => {
      data[k] = v;
    },
    removeItem: (k) => {
      delete data[k];
    },
  };
}

const base = { grade: "B", aimPct: 80, awarenessPct: 70 };
const entry = (id: string, score: number, at: number, name = "AAA"): ScoreEntry => ({ id, name, score, at, ...base });

describe("names", () => {
  it("keeps three uppercase letters or digits", () => {
    expect(sanitizeName("abc")).toBe("ABC");
    expect(sanitizeName("c9!")).toBe("C9");
    expect(sanitizeName("toolong")).toBe("TOO");
    expect(sanitizeName("<b>x</b>")).toBe("BXB");
  });
  it("falls back to the anonymous tag", () => {
    expect(sanitizeName("")).toBe(ANON_NAME);
    expect(sanitizeName("!!! ")).toBe(ANON_NAME);
  });
});

describe("storage", () => {
  it("adds, reads back and ranks scores", () => {
    const store = fakeStore();
    const a = addScore(store, { name: "ace", score: 1200.4, at: 1000, ...base });
    addScore(store, { name: "bob", score: 5000, at: 2000, ...base });
    const all = loadScores(store);
    expect(all).toHaveLength(2);
    expect(a.name).toBe("ACE");
    expect(a.score).toBe(1200);
    expect(topScores(all, 10).map((e) => e.name)).toEqual(["BOB", "ACE"]);
    expect(rankOf(all, a)).toBe(2);
  });

  it("survives corrupt, wrong-shaped and missing data", () => {
    expect(loadScores(fakeStore({ [STORAGE_KEY]: "{not json" }))).toEqual([]);
    expect(loadScores(fakeStore({ [STORAGE_KEY]: '{"a":1}' }))).toEqual([]);
    expect(loadScores(fakeStore())).toEqual([]);
    const mixed = JSON.stringify([entry("ok", 5, 1), { id: 3 }, null, "x", { ...entry("nan", 1, 1), score: "9" }]);
    expect(loadScores(fakeStore({ [STORAGE_KEY]: mixed })).map((e) => e.id)).toEqual(["ok"]);
  });

  it("keeps running when storage throws", () => {
    const broken: KeyValueStore = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("quota");
      },
      removeItem: () => {
        throw new Error("blocked");
      },
    };
    expect(loadScores(broken)).toEqual([]);
    expect(() => addScore(broken, { name: "x", score: 1, at: 1, ...base })).not.toThrow();
    expect(() => clearScores(broken)).not.toThrow();
  });

  it("clears the board", () => {
    const store = fakeStore();
    addScore(store, { name: "a", score: 1, at: 1, ...base });
    clearScores(store);
    expect(loadScores(store)).toEqual([]);
  });

  it("gives every entry a distinct id", () => {
    const store = fakeStore();
    for (let i = 0; i < 50; i++) addScore(store, { name: "a", score: i, at: 5, ...base });
    expect(new Set(loadScores(store).map((e) => e.id)).size).toBe(50);
  });
});

describe("ranking", () => {
  const list = [entry("a", 100, 10), entry("b", 300, 20), entry("c", 300, 15), entry("d", 50, 5000)];

  it("orders by score, earlier run wins a tie", () => {
    expect(topScores(list, 10).map((e) => e.id)).toEqual(["c", "b", "a", "d"]);
    expect(topScores(list, 2).map((e) => e.id)).toEqual(["c", "b"]);
  });

  it("filters to today", () => {
    expect(topScores(list, 10, 1000).map((e) => e.id)).toEqual(["d"]);
    expect(rankOf(list, list[3], 1000)).toBe(1);
    expect(rankOf(list, list[3])).toBe(4);
  });

  it("ranks an entry that is not stored by its score", () => {
    expect(rankOf(list, entry("zz", 200, 1))).toBe(3);
  });

  it("startOfDay is local midnight", () => {
    const now = new Date(2026, 10, 24, 15, 30).getTime();
    const d = new Date(startOfDay(now));
    expect([d.getHours(), d.getMinutes(), d.getDate()]).toEqual([0, 0, 24]);
  });
});

describe("pruning for long event days", () => {
  it("never stores more than the cap and keeps the best and the newest", () => {
    const many: ScoreEntry[] = [];
    for (let i = 0; i < 1200; i++) many.push(entry(`e${i}`, (i * 37) % 1000, i));
    many.push(entry("champ", 99999, 3));
    const kept = prune(many);
    expect(kept.length).toBe(MAX_ENTRIES);
    expect(kept.some((e) => e.id === "champ")).toBe(true);
    expect(kept.some((e) => e.id === "e1199")).toBe(true);
  });

  it("addScore applies the cap", () => {
    const store = fakeStore();
    const seedList: ScoreEntry[] = [];
    for (let i = 0; i < MAX_ENTRIES; i++) seedList.push(entry(`s${i}`, i, i));
    store.setItem(STORAGE_KEY, JSON.stringify(seedList));
    const added = addScore(store, { name: "new", score: 1, at: 999999, ...base });
    const all = loadScores(store);
    expect(all.length).toBe(MAX_ENTRIES);
    expect(all.some((e) => e.id === added.id)).toBe(true);
  });
});

describe("csv export", () => {
  it("writes a ranked sheet", () => {
    const csv = toCsv([entry("a", 100, 0), entry("b", 300, 0, "ZED")]);
    const lines = csv.trim().split("\n");
    expect(lines[0]).toBe("rank,name,score,grade,aim_pct,awareness_pct,played_at");
    expect(lines[1]).toBe("1,ZED,300,B,80,70,1970-01-01T00:00:00.000Z");
    expect(lines[2].startsWith("2,AAA,100")).toBe(true);
  });
});
