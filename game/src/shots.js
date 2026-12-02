// The screenshot scenes behind ?shot=menu|race|finish|results. Each one plays the real
// rules forward from a fresh race for a fixed number of steps, steered by the same AI brain
// the rivals use, so the frame is what a real race looks like and the same seed always
// gives the same frame. No scene is composited or edited: it is the game, mid-race.

import { STEP } from './config.js';
import { TRACKS, buildTrack } from './tracks.js';
import { CARS } from './config.js';
import { createRace, stepRace, stepFinishing, aiInput } from './race.js';
import { createRandom } from './random.js';
import { SCREEN_OVER, SCREEN_PLAY, SCREEN_TITLE } from './render.js';

const IDLE = { throttle: 0, steer: 0, drift: false };
const MAX_STEPS = 60 * 240;

/** Drive the player with the AI brain (skill 1.0, centre line) for one step. */
function autopilotStep(race) {
  const input = aiInput(race, race.player);
  input.drift = false;
  return stepRace(race, input, STEP);
}

/** Run the race forward until `done(race)` is true, or the step cap hits. */
function simulate(race, done) {
  let steps = 0;
  let events = 0;
  while (steps < MAX_STEPS && !done(race)) {
    events |= autopilotStep(race);
    if (race.phase === 'finishing') stepFinishing(race, STEP);
    steps += 1;
  }
  return { steps, events };
}

function menuView() {
  return {
    screen: SCREEN_TITLE,
    menuRow: 0,
    trackIndex: 0,
    carIndex: 1,
    tracks: TRACKS.map((def) => ({ def, bounds: null, samples: null })),
    bestLaps: {},
  };
}

/**
 * Set `race` up for the named scene and return the view the renderer draws:
 * menu (title screen), race (lap 2, just past the start line, pack close), finish (the
 * player crossing the line on the final lap), results (the standings table).
 */
export function stageShot(name, seed) {
  if (name === 'menu') {
    const view = menuView();
    // Build each track once so the menu can draw its mini-map.
    view.tracks = TRACKS.map((def) => {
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
    return { view, race: null };
  }

  const random = createRandom(seed);
  const race = createRace(TRACKS[0], CARS[1], random);
  if (name === 'race') {
    simulate(race, (r) => r.phase === 'race' && r.player.lap >= 1 && r.player.car.dist > 0.06 * r.track.total);
    return { view: { screen: SCREEN_PLAY, race, message: '', messageSub: '' }, race };
  }
  if (name === 'finish') {
    simulate(race, (r) => r.player.finished);
    return { view: { screen: SCREEN_PLAY, race, message: 'FINISH!', messageSub: `3 laps · best lap ${race.player.bestLap.toFixed(1)}s` }, race };
  }
  // results (and any other name): run the whole race out to the standings table.
  simulate(race, (r) => r.phase === 'results');
  return { view: { screen: SCREEN_OVER, race, message: '', messageSub: '' }, race };
}
