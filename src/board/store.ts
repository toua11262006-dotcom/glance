import type { KeyValueStore } from "./leaderboard";

/**
 * localStorage when the browser allows it; otherwise an in-memory stand-in so
 * the game still runs (scores then last until the page is closed).
 */
export function browserStore(): KeyValueStore {
  try {
    const probe = "glance.probe";
    window.localStorage.setItem(probe, "1");
    window.localStorage.removeItem(probe);
    return window.localStorage;
  } catch {
    const mem = new Map<string, string>();
    return {
      getItem: (k) => mem.get(k) ?? null,
      setItem: (k, v) => void mem.set(k, v),
      removeItem: (k) => void mem.delete(k),
    };
  }
}
