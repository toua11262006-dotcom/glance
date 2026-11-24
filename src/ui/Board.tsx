import { useEffect, useMemo, useState } from "react";
import { openBoardLink } from "../board/channel";
import {
  STORAGE_KEY,
  clearScores,
  loadScores,
  startOfDay,
  toCsv,
  topScores,
  type ScoreEntry,
} from "../board/leaderboard";
import { browserStore } from "../board/store";

interface Live {
  score: number;
  timeLeftMs: number;
  combo: number;
}

/**
 * The second-monitor leaderboard. Open it with ?view=board in another window
 * of the same browser. It updates the moment a run ends, with no network.
 * Add &admin=1 for the staff controls (export, clear).
 */
export function Board() {
  const store = useMemo(browserStore, []);
  const admin = useMemo(() => new URLSearchParams(window.location.search).get("admin") === "1", []);
  const [scores, setScores] = useState<ScoreEntry[]>(() => loadScores(store));
  const [live, setLive] = useState<Live | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const refresh = () => {
      setScores(loadScores(store));
      setNow(Date.now());
    };
    let liveTimer = 0;
    const link = openBoardLink((msg) => {
      if (msg.type === "live") {
        setLive({ score: msg.score, timeLeftMs: msg.timeLeftMs, combo: msg.combo });
        // If the game window closes mid-run, drop the live strip.
        window.clearTimeout(liveTimer);
        liveTimer = window.setTimeout(() => setLive(null), 2000);
      } else if (msg.type === "idle") setLive(null);
      else {
        setFresh(msg.highlightId ?? null);
        setLive(null);
        refresh();
      }
    });
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === STORAGE_KEY) refresh();
    };
    window.addEventListener("storage", onStorage);
    // Belt and braces: also poll, and roll over to a new day at midnight.
    const poll = window.setInterval(refresh, 5000);
    return () => {
      link.close();
      window.removeEventListener("storage", onStorage);
      window.clearInterval(poll);
      window.clearTimeout(liveTimer);
    };
  }, [store]);

  const today = topScores(scores, 10, startOfDay(now));
  const best = topScores(scores, 1)[0];
  const playedToday = scores.filter((e) => e.at >= startOfDay(now)).length;

  const exportCsv = () => {
    const blob = new Blob([toCsv(scores)], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `glance-scores-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="board">
      <header className="board-head">
        <h1 className="logo small">
          GLANCE<span className="logo-dot" />
        </h1>
        <div className="board-sub">
          <span>TODAY&apos;S TOP 10</span>
          <span className="muted">{playedToday} runs today</span>
        </div>
      </header>

      <main className="board-main">
        <ol className="board-list">
          {today.length === 0 && <li className="board-empty">No scores yet today. Step up and set the first one.</li>}
          {today.map((e, i) => (
            <li key={e.id} className={`${i === 0 ? "first " : ""}${e.id === fresh ? "fresh" : ""}`}>
              <span className="rank">{i + 1}</span>
              <span className="who">{e.name}</span>
              <span className="grade-chip">{e.grade}</span>
              <span className="split">
                AIM {e.aimPct}% · MAP {e.awarenessPct}%
              </span>
              <span className="pts">{e.score.toLocaleString("en-US")}</span>
            </li>
          ))}
        </ol>

        <aside className="board-side">
          <section className={`live${live ? " on" : ""}`}>
            <h2>{live ? "NOW PLAYING" : "WAITING FOR A PLAYER"}</h2>
            <div className="live-score">{live ? live.score.toLocaleString("en-US") : "-"}</div>
            <div className="live-meta">
              {live ? `${Math.ceil(live.timeLeftMs / 1000)}s left · ${live.combo} combo` : "60 seconds. Mouse only."}
            </div>
          </section>
          <section className="record">
            <h2>ALL-TIME BEST</h2>
            <div className="record-line">
              {best ? (
                <>
                  <b>{best.name}</b> {best.score.toLocaleString("en-US")}
                </>
              ) : (
                "-"
              )}
            </div>
          </section>
          <section className="pitch">
            <p>Anyone can aim.</p>
            <p>
              Can you aim <b>and</b> watch the map?
            </p>
          </section>
        </aside>
      </main>

      {admin && (
        <footer className="board-admin">
          <span>STAFF</span>
          <button type="button" onClick={exportCsv}>
            Export CSV ({scores.length})
          </button>
          {confirmClear ? (
            <>
              <button
                type="button"
                className="danger"
                onClick={() => {
                  clearScores(store);
                  setScores([]);
                  setConfirmClear(false);
                }}
              >
                Yes, erase every score
              </button>
              <button type="button" onClick={() => setConfirmClear(false)}>
                Cancel
              </button>
            </>
          ) : (
            <button type="button" onClick={() => setConfirmClear(true)}>
              Clear all scores
            </button>
          )}
        </footer>
      )}
    </div>
  );
}
