/**
 * The booth leaderboard. It lives entirely in the browser's localStorage, so
 * it needs no server and no Wi-Fi. A second window on another monitor reads
 * the same storage and updates itself live (see channel.ts).
 */
export interface ScoreEntry {
  id: string;
  name: string;
  score: number;
  grade: string;
  aimPct: number;
  awarenessPct: number;
  /** Epoch milliseconds. */
  at: number;
}

/** The slice of Web Storage we use; tests pass in a fake. */
export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const STORAGE_KEY = "glance.scores.v1";
/** Hard cap so a long event day can never fill the storage quota. */
export const MAX_ENTRIES = 500;
export const ANON_NAME = "???";

/** Arcade-style tags: up to three characters, A-Z and 0-9 only. */
export function sanitizeName(raw: string): string {
  const clean = raw.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 3);
  return clean.length > 0 ? clean : ANON_NAME;
}

function isEntry(v: unknown): v is ScoreEntry {
  if (typeof v !== "object" || v === null) return false;
  const e = v as Record<string, unknown>;
  return (
    typeof e.id === "string" &&
    typeof e.name === "string" &&
    typeof e.score === "number" &&
    Number.isFinite(e.score) &&
    typeof e.at === "number"
  );
}

/** Never throws: damaged or missing data just reads as an empty board. */
export function loadScores(store: KeyValueStore): ScoreEntry[] {
  try {
    const raw = store.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isEntry);
  } catch {
    return [];
  }
}

function byRank(a: ScoreEntry, b: ScoreEntry): number {
  return b.score - a.score || a.at - b.at; // ties: whoever set it first
}

/** When over the cap, keep the best scores and the most recent ones. */
export function prune(entries: ScoreEntry[], max = MAX_ENTRIES): ScoreEntry[] {
  if (entries.length <= max) return entries;
  const half = Math.floor(max / 2);
  const keep = new Set<string>();
  for (const e of [...entries].sort(byRank).slice(0, half)) keep.add(e.id);
  for (const e of [...entries].sort((a, b) => b.at - a.at)) {
    if (keep.size >= max) break;
    keep.add(e.id);
  }
  return entries.filter((e) => keep.has(e.id));
}

export function saveScores(store: KeyValueStore, entries: ScoreEntry[]): boolean {
  try {
    store.setItem(STORAGE_KEY, JSON.stringify(entries));
    return true;
  } catch {
    return false; // storage full or blocked: the game keeps running
  }
}

export function addScore(
  store: KeyValueStore,
  input: Omit<ScoreEntry, "id" | "name"> & { name: string },
): ScoreEntry {
  const entry: ScoreEntry = {
    ...input,
    name: sanitizeName(input.name),
    score: Math.max(0, Math.round(input.score)),
    id: `${input.at.toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
  };
  saveScores(store, prune([...loadScores(store), entry]));
  return entry;
}

export function startOfDay(now: number): number {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function topScores(entries: ScoreEntry[], limit: number, since = 0): ScoreEntry[] {
  return entries
    .filter((e) => e.at >= since)
    .sort(byRank)
    .slice(0, limit);
}

/** 1-based place of a score among entries since `since`. */
export function rankOf(entries: ScoreEntry[], entry: ScoreEntry, since = 0): number {
  const pool = entries.filter((e) => e.at >= since).sort(byRank);
  const i = pool.findIndex((e) => e.id === entry.id);
  return i < 0 ? pool.filter((e) => e.score > entry.score).length + 1 : i + 1;
}

export function clearScores(store: KeyValueStore): void {
  try {
    store.removeItem(STORAGE_KEY);
  } catch {
    /* nothing to clear */
  }
}

/** For the event staff: a spreadsheet of everyone who played. */
export function toCsv(entries: ScoreEntry[]): string {
  const rows = [...entries]
    .sort(byRank)
    .map((e, i) =>
      [i + 1, e.name, e.score, e.grade, e.aimPct, e.awarenessPct, new Date(e.at).toISOString()].join(","),
    );
  return ["rank,name,score,grade,aim_pct,awareness_pct,played_at", ...rows].join("\n") + "\n";
}
