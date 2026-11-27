# Glance

**A 60-second map-awareness trial for esports event booths.**

Anyone can aim. Can you aim *and* watch the map?

Glance is a mouse-only mini game. You click targets in the arena, like an aim trainer. But while you do, a small minimap in the corner flashes a red diamond at one of six gates, for under a second. Miss the flash and you get flanked. Call the right gate in time and you score big.

It tests the habit that separates good players from good aimers: glancing at the minimap in the middle of a fight.

**Play it now:** https://toua11262006-dotcom.github.io/glance/ (leaderboard window: [`?view=board`](https://toua11262006-dotcom.github.io/glance/?view=board))

Built for Category 3 (Event Mini Game) of the Cloud9 x JetBrains "Sky's The Limit" Hackathon 2026.

## How to play

1. **Click the targets** before their ring runs out. Faster hits score more.
2. **Threat diamond on the minimap?** (red by default) Click the matching gate (A to F) on the edge of the arena before the window closes.
3. **Friendly ring on the minimap** (blue by default) is a teammate. Leave it alone; calling it costs points.

That is the whole game. There is no tutorial screen: the first ping of every run also lights up the real gate, with the words "click this gate", so players learn the rule by doing it once.

A run lasts 60 seconds and ramps through three phases:

| Phase | Time | What changes |
|---|---|---|
| Warm-up | 0-20 s | Large slow targets, long minimap flashes (0.9 s) |
| Pressure | 20-40 s | Smaller, faster targets. Friendly blue decoys appear. |
| Chaos | 40-60 s | Fast targets, 0.45 s flashes, 2 s to answer |

### Scoring

| Event | Points |
|---|---|
| Target hit | 100, plus up to 100 for speed |
| Threat called | 600, plus up to 400 for speed |
| Flanked (threat not called) | -500 |
| Wrong gate, or calling when there is no threat | -150 |
| Click on empty floor | -25 |

Every success in a row adds 5% to your points, up to x2. Any mistake resets the streak. Calls are worth far more than hits on purpose: pure aim with no map awareness tops out around grade C.

### The result screen

After the buzzer you get a score, a grade (S to D), two separate ratings (**Aim** and **Map awareness**) and a one-line verdict such as *"Sharp aim, but 4 flanks walked in behind you. Glance at the map between shots."* Enter a three-character tag with the mouse or keyboard and you are on the board.

## Running it at a booth

Glance is a static web page. It needs no server-side code, no account and no internet connection once it is on the machine.

```bash
npm install
npm run booth      # builds, then serves on http://127.0.0.1:4173
```

Open `http://127.0.0.1:4173` in Chrome or Edge and press F11 for full screen.

### Second-monitor leaderboard (works without Wi-Fi)

Open a **second window of the same browser** on the other monitor:

```
http://127.0.0.1:4173/?view=board
```

(or press **LEADERBOARD WINDOW** on the title screen). It shows today's top 10 and the all-time best, and it follows the current player's score live. Scores are stored in the browser's `localStorage` and the two windows talk over `BroadcastChannel`, so nothing leaves the machine.

Staff controls: add `&admin=1` to the board URL for **Export CSV** and **Clear all scores**.

### Built for a queue

- A run is 60 seconds; countdown, result and name entry add about 20 more.
- The result screen saves by itself after 30 seconds and the game returns to the title after 12 more, so an abandoned station resets on its own.
- **Esc** returns to the title from any screen (staff reset). **M** mutes sound.
- The title screen plays a live demo so passers-by see the game before they touch it.
- Storage is capped at 500 runs (the best and the most recent are kept), and corrupted storage is ignored instead of crashing.
- If the tab is hidden or the machine stalls, the game does not fast-forward.
- Works with a mouse, a trackpad or a touch screen. Threats and friendlies differ by shape (diamond / ring) as well as colour.
- **High-contrast colours.** Press **C** or the COLOURS button on the title screen to switch threats to orange and friendlies to purple, for players who find red and blue hard to tell apart. The choice is remembered on that machine.

## Development

Requirements: Node.js 20 or newer.

```bash
npm install
npm run dev        # hot-reloading dev server
npm test           # 45 unit and simulation tests
npm run build      # type-check and build to dist/
```

### How it is built

| Path | What it is |
|---|---|
| `src/game/engine.ts` | The whole game as a deterministic simulation: no DOM, no clock. Given a seed, elapsed time and clicks, it always produces the same run. |
| `src/game/config.ts` | Every tuning number: arena, gates, phases, points. |
| `src/game/summary.ts` | Grade, ratings and verdict for a finished run. |
| `src/game/bot.ts` | A scripted player. It powers the title-screen demo and plays full runs inside the tests. |
| `src/game/render.ts` | Canvas 2D renderer (reads state, never changes it). |
| `src/game/audio.ts` | Sound, synthesised with Web Audio. No audio files. |
| `src/game/palette.ts` | Default and high-contrast colour sets, and the saved preference. |
| `src/board/` | Leaderboard storage, CSV export and the window-to-window link. |
| `src/ui/` | React screens: title, results, saved, and the leaderboard window. |

Because the engine is deterministic, balance is tested rather than guessed. `balance.test.ts` has three bots play 40 runs each and asserts that a near-perfect player earns an S, an average player lands on B or C, and a player with perfect aim who never looks at the map is capped at C and labelled "TUNNEL VISION". Another test plays 300 runs back to back to check that nothing grows without bound.

Stack: TypeScript, React 18, Vite, Vitest. No runtime dependencies beyond React.

## Data and assets

- **No external data.** Glance does not use the GRID esports data set or any other data source. (GRID data is optional for this category.)
- **No third-party assets.** All graphics are drawn in code on a canvas. All sound is synthesised at run time. Fonts are the ones already installed on the machine; nothing is downloaded.
- **Original presentation.** The name, look, rules and wording are original. The game uses no names, artwork, maps, characters or sounds from any published game, and no Cloud9, JetBrains or Riot Games logos or trademarks.

## License

MIT. See [LICENSE](LICENSE).
