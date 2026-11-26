import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { openBoardLink, type BoardLink } from "../board/channel";
import { addScore, loadScores, rankOf, startOfDay, topScores, type ScoreEntry } from "../board/leaderboard";
import { browserStore } from "../board/store";
import { Sound } from "../game/audio";
import { createBot, type Bot, type BotSkill } from "../game/bot";
import { COUNTDOWN_MS, H, RUN_MS, W } from "../game/config";
import { click, createGame, drainFx, update, type GameState } from "../game/engine";
import { loadPalette, savePalette, togglePalette, type PaletteMode } from "../game/palette";
import { Renderer } from "../game/render";
import { summarize, type RunSummary } from "../game/summary";

type Mode = "attract" | "countdown" | "playing" | "results" | "saved";

/** The demo player on the title screen: good, but visibly human. */
const DEMO_SKILL: BotSkill = { aimDelay: 480, accuracy: 0.95, glanceRate: 0.85, callDelay: 900, baitRate: 0 };

/** Seconds a finished player may sit on a screen before the booth resets. */
const RESULTS_IDLE_S = 30;
const SAVED_IDLE_S = 12;

const KEYS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789".split("");

export function Game() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const store = useMemo(browserStore, []);
  const sound = useMemo(() => new Sound(), []);

  const [mode, setMode] = useState<Mode>("attract");
  const modeRef = useRef<Mode>("attract");
  const [summary, setSummary] = useState<RunSummary | null>(null);
  const [name, setName] = useState("");
  const [saved, setSaved] = useState<ScoreEntry | null>(null);
  const [scores, setScores] = useState<ScoreEntry[]>(() => loadScores(store));
  const [muted, setMuted] = useState(false);
  const [palette, setPalette] = useState<PaletteMode>(() => loadPalette());
  const [idleLeft, setIdleLeft] = useState(0);

  const gameRef = useRef<GameState>(createGame(1));
  const botRef = useRef<Bot | null>(null);
  const rendererRef = useRef<Renderer | null>(null);
  const linkRef = useRef<BoardLink | null>(null);
  const countdownEndRef = useRef(0);
  const lastTickRef = useRef(4);
  const finishRef = useRef<() => void>(() => {});

  const go = useCallback((m: Mode) => {
    modeRef.current = m;
    setMode(m);
  }, []);

  const startDemo = useCallback(() => {
    const seed = (Date.now() & 0xffffff) + 1;
    gameRef.current = createGame(seed);
    botRef.current = createBot(DEMO_SKILL, seed);
    rendererRef.current?.reset();
  }, []);

  const toAttract = useCallback(() => {
    setSummary(null);
    setSaved(null);
    setName("");
    setScores(loadScores(store));
    startDemo();
    linkRef.current?.send({ type: "idle" });
    go("attract");
  }, [go, startDemo, store]);

  const startRun = useCallback(() => {
    sound.unlock();
    sound.uiClick();
    setSummary(null);
    setSaved(null);
    setName("");
    gameRef.current = createGame((Date.now() ^ Math.floor(Math.random() * 1e9)) >>> 0);
    botRef.current = null;
    rendererRef.current?.reset();
    countdownEndRef.current = performance.now() + COUNTDOWN_MS;
    lastTickRef.current = 4;
    go("countdown");
  }, [go, sound]);

  finishRef.current = () => {
    setSummary(summarize(gameRef.current));
    sound.finish();
    linkRef.current?.send({ type: "idle" });
    setIdleLeft(RESULTS_IDLE_S);
    go("results");
  };

  const save = useCallback(
    (rawName: string) => {
      if (modeRef.current !== "results" || !summary) return;
      const entry = addScore(store, {
        name: rawName,
        score: summary.score,
        grade: summary.grade,
        aimPct: summary.aimPct,
        awarenessPct: summary.awarenessPct,
        at: Date.now(),
      });
      sound.uiClick();
      setSaved(entry);
      setScores(loadScores(store));
      linkRef.current?.send({ type: "scores-changed", highlightId: entry.id });
      setIdleLeft(SAVED_IDLE_S);
      go("saved");
    },
    [go, sound, store, summary],
  );

  const typeKey = useCallback(
    (k: string) => {
      sound.uiClick();
      setIdleLeft(RESULTS_IDLE_S);
      setName((n) => (k === "DEL" ? n.slice(0, -1) : n.length < 3 ? n + k : n));
    },
    [sound],
  );

  // One render loop for the whole life of the page.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const renderer = new Renderer(canvas);
    rendererRef.current = renderer;
    renderer.resize();
    const onResize = () => renderer.resize();
    window.addEventListener("resize", onResize);
    const link = openBoardLink();
    linkRef.current = link;
    startDemo();

    // Development only: lets automated checks read the live game state.
    if (import.meta.env.DEV) {
      (window as unknown as Record<string, unknown>).__glance = { game: () => gameRef.current, mode: () => modeRef.current };
    }

    let raf = 0;
    let last = performance.now();
    let lastLive = 0;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      // After a stall (tab hidden, laptop lid) never fast-forward the game.
      const dt = Math.min(100, now - last);
      last = now;
      const m = modeRef.current;
      const g = gameRef.current;

      if (m === "attract") {
        botRef.current?.step(g);
        update(g, dt);
        renderer.ingest(drainFx(g), now);
        if (g.over) startDemo();
        renderer.draw(gameRef.current, { now, demo: true, cursor: botRef.current?.cursor });
      } else if (m === "countdown") {
        const left = countdownEndRef.current - now;
        const sec = Math.ceil(left / 1000);
        if (sec < lastTickRef.current && sec >= 1) {
          lastTickRef.current = sec;
          sound.tick();
        }
        if (left <= 0) {
          sound.go();
          modeRef.current = "playing";
          setMode("playing");
          renderer.draw(g, { now });
        } else renderer.draw(g, { now, countdownMs: left });
      } else if (m === "playing") {
        update(g, dt);
        const fx = drainFx(g);
        renderer.ingest(fx, now);
        sound.play(fx, g.combo);
        if (now - lastLive > 200) {
          lastLive = now;
          link.send({ type: "live", score: g.score, timeLeftMs: RUN_MS - g.t, combo: g.combo });
        }
        renderer.draw(g, { now });
        if (g.over) finishRef.current();
      } else {
        renderer.draw(g, { now });
      }
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
      link.close();
    };
  }, [sound, startDemo]);

  // Booth auto-reset: nobody is left staring at a finished run.
  useEffect(() => {
    if (mode !== "results" && mode !== "saved") return;
    const id = window.setInterval(() => setIdleLeft((n) => n - 1), 1000);
    return () => window.clearInterval(id);
  }, [mode]);
  useEffect(() => {
    if (idleLeft > 0) return;
    if (mode === "results") save(name);
    else if (mode === "saved") toAttract();
  }, [idleLeft, mode, name, save, toAttract]);

  useEffect(() => {
    savePalette(palette);
    rendererRef.current?.setPalette(palette);
  }, [palette]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const m = modeRef.current;
      if (e.key === "Escape") {
        toAttract(); // staff reset, from any screen
        return;
      }
      if (m !== "results" && e.key.toLowerCase() === "c") {
        setPalette((current) => togglePalette(current));
        return;
      }
      if (m === "attract" && (e.key === "Enter" || e.key === " ")) {
        e.preventDefault();
        startRun();
      } else if (m === "results") {
        if (e.key === "Enter") save(name);
        else if (e.key === "Backspace") typeKey("DEL");
        else if (/^[a-zA-Z0-9]$/.test(e.key)) typeKey(e.key.toUpperCase());
      } else if (m === "saved" && (e.key === "Enter" || e.key === " ")) {
        e.preventDefault();
        startRun();
      } else if (e.key === "m" || e.key === "M") {
        setMuted(sound.toggleMute());
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [name, save, sound, startRun, toAttract, typeKey]);

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (modeRef.current !== "playing") return;
    const rect = e.currentTarget.getBoundingClientRect();
    click(gameRef.current, ((e.clientX - rect.left) / rect.width) * W, ((e.clientY - rect.top) / rect.height) * H);
  };

  const today = startOfDay(Date.now());
  const todayTop = topScores(scores, 8, today);

  return (
    <div className="screen" data-palette={palette}>
      <div className={`stage mode-${mode}`}>
        <canvas
          ref={canvasRef}
          className="arena"
          onPointerDown={onPointerDown}
          onContextMenu={(e) => e.preventDefault()}
        />

        {mode === "attract" && (
          <div className="overlay attract" onPointerDown={startRun} role="button" aria-label="Start the game">
            <div className="attract-main">
              <p className="kicker">60-SECOND MAP AWARENESS TRIAL</p>
              <h1 className="logo">
                GLANCE<span className="logo-dot" />
              </h1>
              <p className="tagline">Anyone can aim. Can you aim and watch the map?</p>
              <ol className="howto">
                <li>
                  <span className="icon icon-target" />
                  <span>
                    <b>Click the targets</b> before they fade.
                  </span>
                </li>
                <li>
                  <span className="icon icon-threat" />
                  <span>
                    Threat diamond on the <b>minimap</b>? <b>Click that gate</b> on the edge.
                  </span>
                </li>
                <li>
                  <span className="icon icon-friendly" />
                  <span>
                    Friendly ring is a teammate. <b>Leave it.</b>
                  </span>
                </li>
              </ol>
              <div className="cta">CLICK ANYWHERE TO START</div>
            </div>
            <aside className="attract-side">
              <h2>TODAY&apos;S BEST</h2>
              {todayTop.length === 0 ? (
                <p className="empty">No scores yet. Set the first one.</p>
              ) : (
                <ol className="mini-board">
                  {todayTop.slice(0, 5).map((e, i) => (
                    <li key={e.id}>
                      <span className="rank">{i + 1}</span>
                      <span className="who">{e.name}</span>
                      <span className="pts">{e.score.toLocaleString("en-US")}</span>
                    </li>
                  ))}
                </ol>
              )}
            </aside>
          </div>
        )}

        {mode === "results" && summary && (
          <div className="overlay results">
            <div className="results-top">
              <div className={`grade grade-${summary.grade}`}>{summary.grade}</div>
              <div className="results-head">
                <p className="kicker">YOUR RESULT</p>
                <div className="final-score">{summary.score.toLocaleString("en-US")}</div>
                <div className="title">{summary.title}</div>
              </div>
            </div>
            <div className="meters">
              <Meter
                label="AIM"
                pct={summary.aimPct}
                detail={`${summary.hits}/${summary.targets} targets${summary.avgHitMs ? ` · ${summary.avgHitMs} ms avg` : ""}`}
              />
              <Meter
                label="MAP AWARENESS"
                pct={summary.awarenessPct}
                detail={`${summary.called}/${summary.threats} threats called${summary.avgCallMs ? ` · ${summary.avgCallMs} ms avg` : ""} · ${summary.flanked} flanked`}
                accent
              />
            </div>
            <p className="verdict">{summary.verdict}</p>
            <div className="entry">
              <div className="tag">
                <p className="kicker">ENTER YOUR TAG</p>
                <div className="slots" aria-label="Your tag">
                  {[0, 1, 2].map((i) => (
                    <span key={i} className={`slot${i === name.length ? " slot-active" : ""}`}>
                      {name[i] ?? ""}
                    </span>
                  ))}
                </div>
              </div>
              <div className="keys">
                {KEYS.map((k) => (
                  <button key={k} type="button" onClick={() => typeKey(k)}>
                    {k}
                  </button>
                ))}
                <button type="button" className="key-wide" onClick={() => typeKey("DEL")}>
                  DELETE
                </button>
              </div>
              <div className="entry-actions">
                <button type="button" className="primary" onClick={() => save(name)}>
                  SAVE SCORE
                </button>
                <span className="idle">saves automatically in {Math.max(0, idleLeft)}s</span>
              </div>
            </div>
          </div>
        )}

        {mode === "saved" && saved && summary && (
          <div className="overlay saved">
            <p className="kicker">YOU ARE</p>
            <div className="place">
              #{rankOf(scores, saved, today)} <small>TODAY</small>
            </div>
            <ol className="mini-board big">
              {todayTop.map((e, i) => (
                <li key={e.id} className={e.id === saved.id ? "me" : ""}>
                  <span className="rank">{i + 1}</span>
                  <span className="who">{e.name}</span>
                  <span className="grade-chip">{e.grade}</span>
                  <span className="pts">{e.score.toLocaleString("en-US")}</span>
                </li>
              ))}
              {!todayTop.some((e) => e.id === saved.id) && (
                <li className="me">
                  <span className="rank">{rankOf(scores, saved, today)}</span>
                  <span className="who">{saved.name}</span>
                  <span className="grade-chip">{saved.grade}</span>
                  <span className="pts">{saved.score.toLocaleString("en-US")}</span>
                </li>
              )}
            </ol>
            <div className="entry-actions">
              <button type="button" className="primary" onClick={startRun}>
                PLAY AGAIN
              </button>
              <button type="button" className="ghost" onClick={toAttract}>
                NEXT PLAYER
              </button>
              <span className="idle">next player in {Math.max(0, idleLeft)}s</span>
            </div>
          </div>
        )}

        {(mode === "attract" || mode === "saved") && (
          <div className="staff">
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => setMuted(sound.toggleMute())}
            >
              {muted ? "SOUND OFF" : "SOUND ON"}
            </button>
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => setPalette((current) => togglePalette(current))}
              aria-pressed={palette === "high-contrast"}
            >
              COLOURS: {palette === "high-contrast" ? "HIGH CONTRAST" : "DEFAULT"}
            </button>
            <a
              href="?view=board"
              target="glance-board"
              rel="noopener"
              onPointerDown={(e) => e.stopPropagation()}
            >
              LEADERBOARD WINDOW
            </a>
          </div>
        )}
      </div>
    </div>
  );
}

function Meter({ label, pct, detail, accent }: { label: string; pct: number; detail: string; accent?: boolean }) {
  return (
    <div className={`meter${accent ? " meter-accent" : ""}`}>
      <div className="meter-head">
        <span>{label}</span>
        <b>{pct}%</b>
      </div>
      <div className="meter-track">
        <div className="meter-fill" style={{ width: `${pct}%` }} />
      </div>
      <div className="meter-detail">{detail}</div>
    </div>
  );
}
