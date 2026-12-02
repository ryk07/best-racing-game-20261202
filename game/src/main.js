// Boot and the one loop: input is read every frame, the race advances in fixed 1/60 s
// steps (several in a slow frame, none in a fast one), and the renderer paints what is
// there. The game moves between four screens: menu, race, paused and results.
//
// ?seed=N fixes the race. ?shot=menu|race|finish|results (with &seed=N) stages that scene
// instead of running the loop, paints it twice and sets window.__shotReady for a screenshot.

import { BEST_KEY, CARS, STEP } from './config.js';
import { TRACKS, buildTrack } from './tracks.js';
import { createRandom } from './random.js';
import { createRace, stepRace, stepFinishing, RACE_EVENT_LAP, RACE_EVENT_FINISH, RACE_EVENT_SCRAPE, RACE_EVENT_PAD, RACE_EVENT_FINAL_LAP } from './race.js';
import { ACTION_CONFIRM, ACTION_PAUSE, ACTION_RESTART, ACTION_MUTE, createInput } from './input.js';
import { createAudio } from './audio.js';
import { createRenderer, SCREEN_OVER, SCREEN_PAUSED, SCREEN_PLAY, SCREEN_TITLE } from './render.js';
import { stageShot } from './shots.js';

/** The longest frame the loop catches up on; a longer stall (a hidden tab) is dropped. */
const MAX_FRAME = 0.25;

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const renderer = createRenderer(canvas);
const audio = createAudio();

/** Best lap per track id, kept in localStorage. */
function readBestLaps() {
  try {
    return JSON.parse(window.localStorage.getItem(BEST_KEY) ?? '{}') || {};
  } catch {
    return {};
  }
}

function saveBestLap(trackId, seconds) {
  try {
    const best = readBestLaps();
    if (!best[trackId] || seconds < best[trackId]) {
      best[trackId] = seconds;
      window.localStorage.setItem(BEST_KEY, JSON.stringify(best));
    }
  } catch {
    // Storage can be off (private windows): the best lap then lasts this visit only.
  }
}

/** Track shapes for the menu's mini-maps: bounds + samples, built once. */
function menuTracks() {
  return TRACKS.map((def) => {
    const t = buildTrack(def);
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const s of t.samples) {
      minX = Math.min(minX, s.x);
      minY = Math.min(minY, s.y);
      maxX = Math.max(maxX, s.x);
      maxY = Math.max(maxY, s.y);
    }
    return { def, bounds: { minX, minY, maxX, maxY, w: maxX - minX, h: maxY - minY }, samples: t.samples };
  });
}

function runShot(name) {
  const { view, race } = stageShot(name, seed);
  if (race) renderer.setTrack(race.track);
  renderer.resize();
  let painted = 0;
  function paint() {
    renderer.draw(view, STEP);
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function runGame() {
  const input = createInput(canvas);
  let screen = SCREEN_TITLE;
  let menuRow = 0;
  let trackIndex = 0;
  let carIndex = 0;
  let race = null;
  let bestLaps = readBestLaps();
  let tracks = menuTracks();
  let message = '';
  let messageSub = '';
  let messageTimer = 0;
  let lastCountdown = 4;
  let menuDir = 0;
  let menuDirTimer = 0;
  let menuRowDir = 0;
  let menuRowTimer = 0;
  let accumulator = 0;
  let last = performance.now();

  // Screen readers (and anyone watching the page's text) hear the screen changes.
  function announce(text) {
    status.textContent = text;
  }

  function showMessage(text, sub, seconds) {
    message = text;
    messageSub = sub || '';
    messageTimer = seconds || 2.2;
  }

  function startRace() {
    const trackDef = TRACKS[trackIndex];
    const carDef = CARS[carIndex];
    race = createRace(trackDef, carDef, createRandom(seed));
    // Debug handle for the play-test: the live race state, read-only from outside.
    window.__race = race;
    renderer.setTrack(race.track);
    message = '';
    messageSub = '';
    messageTimer = 0;
    lastCountdown = 4;
    screen = SCREEN_PLAY;
    announce(`${trackDef.name}. Three laps. Get ready.`);
  }

  function finishRace() {
    const p = race.player;
    if (p.bestLap) saveBestLap(race.track.def.id, p.bestLap);
    bestLaps = readBestLaps();
    audio.fanfare();
    audio.engineOff();
    announce(`Finished ${p.position === 1 ? 'first' : `in position ${p.position}`}. Best lap ${p.bestLap ? p.bestLap.toFixed(1) : '—'} seconds.`);
  }

  function backToMenu() {
    audio.engineOff();
    audio.skidOff();
    screen = SCREEN_TITLE;
    race = null;
    window.__race = null;
    tracks = menuTracks();
    announce('Sunset Coast Grand Prix. Pick a track and a car.');
  }

  function handleActions(dtFrame) {
    const actions = input.takeActions();
    if (actions & ACTION_MUTE) {
      const muted = audio.toggleMute();
      announce(muted ? 'Sound off.' : 'Sound on.');
    }
    if (screen === SCREEN_TITLE) {
      // A click this frame is for picking a card, not for starting the race.
      const click = input.takeClick();
      const picked = click ? handleMenuClick(click) : null;
      const dir = input.menuDirection();
      const upDown = input.menuUpDown();
      if (dir !== menuDir) {
        menuDir = dir;
        menuDirTimer = 0.22;
        if (dir !== 0) moveMenu(dir, 0);
      } else if (dir !== 0) {
        menuDirTimer -= dtFrame;
        if (menuDirTimer <= 0) {
          menuDirTimer = 0.18;
          moveMenu(dir, 0);
        }
      }
      if (upDown !== menuRowDir) {
        menuRowDir = upDown;
        menuRowTimer = 0.22;
        if (upDown !== 0) moveMenu(0, upDown);
      } else if (upDown !== 0) {
        menuRowTimer -= dtFrame;
        if (menuRowTimer <= 0) {
          menuRowTimer = 0.18;
          moveMenu(0, upDown);
        }
      }
      if ((actions & ACTION_CONFIRM) && !picked) {
        audio.unlock();
        startRace();
      } else if (picked === 'race') {
        audio.unlock();
        startRace();
      }
      return;
    }
    if (screen === SCREEN_PLAY && race) {
      if (actions & ACTION_CONFIRM) audio.unlock();
      if (actions & ACTION_PAUSE) {
        screen = SCREEN_PAUSED;
        audio.engineOff();
        audio.skidOff();
        announce('Paused.');
      } else if (actions & ACTION_RESTART) {
        startRace();
      }
      return;
    }
    if (screen === SCREEN_PAUSED) {
      if (actions & (ACTION_PAUSE | ACTION_CONFIRM)) {
        screen = SCREEN_PLAY;
        announce('Racing.');
      } else if (actions & ACTION_RESTART) {
        startRace();
      }
      return;
    }
    if (screen === SCREEN_OVER) {
      if (actions & ACTION_CONFIRM) {
        audio.unlock();
        startRace();
      } else if (actions & ACTION_RESTART) {
        backToMenu();
      }
    }
  }

  /** Move the menu cursor: dir picks a track/car, rowDir picks the row. */
  function moveMenu(dir, rowDir) {
    if (rowDir !== 0) menuRow = (menuRow + rowDir + 2) % 2;
    if (dir !== 0) {
      if (menuRow === 0) trackIndex = (trackIndex + dir + TRACKS.length) % TRACKS.length;
      else carIndex = (carIndex + dir + CARS.length) % CARS.length;
    }
  }

  /** Mouse clicks on the menu: track cards, car cards, or the race button line.
   * Returns 'card' when a card was picked, 'race' when the race line was clicked,
   * null when the click landed nowhere useful. */
  function handleMenuClick(click) {
    const rect = canvas.getBoundingClientRect();
    const x = ((click.x - rect.left) / rect.width) * 1280;
    const y = ((click.y - rect.top) / rect.height) * 720;
    const cardW = 300;
    const gap = 24;
    const x0 = (1280 - (cardW * 3 + gap * 2)) / 2;
    for (let i = 0; i < 3; i += 1) {
      const cx = x0 + i * (cardW + gap);
      if (x >= cx && x <= cx + cardW && y >= 232 && y <= 428) {
        trackIndex = i;
        menuRow = 0;
        return 'card';
      }
    }
    const cw = 222;
    const cgap = 16;
    const cx0 = (1280 - (cw * 4 + cgap * 3)) / 2;
    for (let i = 0; i < 4; i += 1) {
      const cx = cx0 + i * (cw + cgap);
      if (x >= cx && x <= cx + cw && y >= 446 && y <= 594) {
        carIndex = i;
        menuRow = 1;
        return 'card';
      }
    }
    if (y >= 650) return 'race';
    return null;
  }

  function step() {
    if (!race) return;
    if (screen !== SCREEN_PLAY) return;
    if (race.phase === 'countdown') {
      stepRace(race, { throttle: 0, steer: 0, drift: false }, STEP);
      const n = Math.ceil(race.countdown);
      if (n < lastCountdown && n > 0) {
        lastCountdown = n;
        audio.countBeep(false);
      } else if (race.phase === 'race' && lastCountdown !== 0) {
        lastCountdown = 0;
        audio.countBeep(true);
        showMessage('GO!', '', 0.9);
      }
      return;
    }
    if (race.phase === 'race') {
      const events = stepRace(race, input.drive(), STEP);
      if (events & RACE_EVENT_LAP) audio.lapChime();
      if (events & RACE_EVENT_FINAL_LAP) showMessage('FINAL LAP!', 'One more — hold the line', 2.5);
      if (events & RACE_EVENT_PAD) audio.boostWhoosh();
      if (events & RACE_EVENT_SCRAPE) audio.scrape();
      if (events & RACE_EVENT_FINISH) finishRace();
      const p = race.player;
      const speed01 = Math.min(1, Math.hypot(p.car.vx, p.car.vy) / 620);
      audio.engine(speed01, p.car.boostTimer > 0);
      if (p.car.drifting) audio.skid(0.8);
      else if (p.car.offroad && speed01 > 0.3) audio.skid(0.4);
      else audio.skidOff();
      return;
    }
    if (race.phase === 'finishing') {
      stepFinishing(race, STEP);
      if (race.phase === 'results') screen = SCREEN_OVER;
    }
  }

  function frame(now) {
    requestAnimationFrame(frame);
    const dtFrame = Math.min((now - last) / 1000, MAX_FRAME);
    last = now;
    handleActions(dtFrame);
    if (messageTimer > 0) {
      messageTimer -= dtFrame;
      if (messageTimer <= 0) {
        message = '';
        messageSub = '';
      }
    }
    accumulator += dtFrame;
    while (accumulator >= STEP && screen === SCREEN_PLAY) {
      step();
      accumulator -= STEP;
      if (screen !== SCREEN_PLAY) break;
    }
    if (screen !== SCREEN_PLAY) accumulator = 0;
    renderer.updateFx(STEP, race && screen !== SCREEN_TITLE ? race : null);
    const view = {
      screen,
      race,
      menuRow,
      trackIndex,
      carIndex,
      tracks,
      bestLaps,
      message: screen === SCREEN_PLAY ? message : '',
      messageSub: screen === SCREEN_PLAY ? messageSub : '',
    };
    renderer.draw(view, STEP);
  }

  renderer.resize();
  window.addEventListener('resize', () => renderer.resize());
  // Leaving the tab pauses a running race rather than letting rivals drive off unseen.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen === SCREEN_PLAY && race && race.phase === 'race') {
      screen = SCREEN_PAUSED;
      audio.engineOff();
      audio.skidOff();
      announce('Paused.');
    }
  });

  announce('Sunset Coast Grand Prix. Pick a track and a car, then press Enter to race.');
  requestAnimationFrame(frame);
}

if (shot) runShot(shot);
else runGame();
