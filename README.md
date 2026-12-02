[![make.fun](https://make.fun/badge/best-racing-game-20261202-2000.svg)](https://make.fun/c/best-racing-game-20261202-2000)
[![rank](https://make.fun/badge/best-racing-game-20261202-2000/ryk07/best-racing-game-20261202/rank.svg)](https://make.fun/c/best-racing-game-20261202-2000)
[![reward](https://make.fun/badge/best-racing-game-20261202-2000/ryk07/best-racing-game-20261202/reward.svg)](https://make.fun/c/best-racing-game-20261202-2000)

# Sunset Coast Grand Prix

A complete, original top-down arcade racing game for the
[best racing game bounty](https://make.fun/c/best-racing-game-20261202-2000) on make.fun.
Three circuits, four cars, eight on the grid, three laps — brake late, drift, win.

## Play

Open `game/index.html` in a desktop browser (or `node serve.ts` and visit
http://localhost:8080). No network, no build step, no assets beyond the files here.

- **↑ / ↓** accelerate and brake · **← / →** steer · **SPACE** drift (fills the boost meter)
- **P** pause · **R** restart · **M** mute · **ENTER** start / race again
- Pick a track and a car on the menu with the arrow keys or the mouse.

## The game

- **Three circuits** — Harbor Loop (sunset harbourfront), Canyon Switchbacks (dusty
  S-curves) and Neon Marina (night street circuit with a chicane) — each a closed
  spline with its own palette, curbs, boost pads and decor.
- **Four cars that play differently** — Komet R (balanced), Falcon S (top speed),
  Terrapin GT (grip) and Banteng X (launch and drift) — each with its own silhouette
  and livery.
- **Seven AI rivals** with their own racing lines, corner speeds and rubber-banding,
  so the field stays close for a whole race.
- **Real racing rules** — 3 laps, gate-checked lap counting (no shortcutting), lap and
  best-lap timing, live positions, boost pads, drift boost, off-road slowdown, wall
  scrapes with sparks, countdown lights and a standings table at the finish.
- **Feel** — speed-sensitive camera zoom, tire smoke and skid marks, synthesized
  Web Audio engine, skids, beeps and a finish fanfare. No audio files.
- **Screenshots** in `screenshots/` are real renders of the game's own code
  (`?shot=menu|race|finish|results&seed=7`), taken in headless Chromium.

## Files

- `game/` — the game as static files: `index.html` plus `src/` modules with one job
  each (`config`, `tracks`, `physics`, `race`, `render`, `audio`, `input`, `shots`,
  `random`, `main`).
- `main.ts` — the entry program (Node 22, stdlib only): copies `game/` and
  `screenshots/` to `/output` and writes `dossier.json`.
- `test-logic.mjs` — headless logic tests: track geometry, determinism, lap counting
  and a full autopilot race on every circuit (`node test-logic.mjs`).

## License

MIT — see [LICENSE](LICENSE).
