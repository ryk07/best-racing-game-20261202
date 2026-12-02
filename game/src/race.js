// The race itself: laps, checkpoints, positions, timing and the AI drivers. Pure logic —
// no drawing, no sound, no DOM — so the logic tests can run a whole race headlessly.
//
// Lap counting: four gates sit at 0, 25, 50 and 75% of the loop. A car must pass gates 1, 2
// and 3 in order before the start line counts as a lap, so cutting a corner or turning
// around can never manufacture a lap. Positions sort by laps completed, then distance along
// the loop; a finished car keeps its finish time and stays ahead of every car still racing.

import { LAPS, RIVALS, RUBBER, STEP } from './config.js';
import { buildTrack, sampleAt } from './tracks.js';
import { createCar, stepCar, collideCars, carSpeed, EVENT_SCRAPE, EVENT_PAD } from './physics.js';

export const RACE_EVENT_LAP = 1;
export const RACE_EVENT_FINISH = 2;
export const RACE_EVENT_SCRAPE = 4;
export const RACE_EVENT_PAD = 8;
export const RACE_EVENT_FINAL_LAP = 16;

const GATES = [0.25, 0.5, 0.75];

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function angleDiff(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return d;
}

/** One driver on the grid: a car, its race numbers and (for rivals) its skill and racing line. */
function makeDriver(car, isPlayer, skill, lineOffset) {
  return {
    car,
    isPlayer,
    skill,
    lineOffset,
    lap: 0,
    /** Distance along the loop this lap, unwrapped across the start line. */
    progress: 0,
    lastDist: 0,
    gates: 0,
    lapStart: 0,
    lapTimes: [],
    bestLap: 0,
    finished: false,
    finishTime: 0,
    position: 0,
    /** Seconds of driving the wrong way (progress falling) — the HUD warns at 2 s. */
    wrongWay: 0,
    /** Boost meter 0..1: drifting fills it, a full meter fires a boost. */
    boost: 0,
  };
}

/**
 * Create a race on track definition `trackDef` with the player's car `carDef` and a seeded
 * random source. Rivals get spread skills and their own preferred line through the corners.
 */
export function createRace(trackDef, carDef, random) {
  const track = buildTrack(trackDef);
  const drivers = [];
  const playerCar = createCar(track.grid[7].x, track.grid[7].y, track.startHeading, carDef);
  drivers.push(makeDriver(playerCar, true, 1, 0));
  const skills = [0.99, 0.97, 0.95, 0.93, 0.91, 0.89, 0.86];
  for (let i = 0; i < RIVALS; i += 1) {
    const slot = i;
    const rivalCar = createCar(track.grid[slot].x, track.grid[slot].y, track.startHeading, {
      top: 0.97 + random() * 0.05,
      accel: 0.95 + random() * 0.08,
      grip: 0.95 + random() * 0.08,
      drift: 1,
    });
    drivers.push(makeDriver(rivalCar, false, skills[i], (random() * 2 - 1) * 34));
  }
  for (const d of drivers) {
    d.lastDist = d.car.dist;
    d.progress = d.car.dist;
  }
  // Grid order is the starting order, so the HUD never shows a 0th place mid-countdown.
  sortPositions({ drivers, track });
  return {
    track,
    drivers,
    player: drivers[0],
    time: 0,
    phase: 'countdown',
    countdown: 3.2,
    countdownBeep: 4,
    finished: false,
    finishDelay: 0,
    message: '',
    messageTimer: 0,
  };
}

/** Where a driver is on the loop, in absolute px: laps * length + distance this lap. */
function absoluteProgress(driver, track) {
  return driver.lap * track.total + driver.car.dist;
}

/** Sort drivers into race order: finished first by finish time, then by absolute progress. */
export function sortPositions(race) {
  const sorted = [...race.drivers].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return absoluteProgress(b, race.track) - absoluteProgress(a, race.track);
  });
  sorted.forEach((d, i) => {
    d.position = i + 1;
  });
  return sorted;
}

/**
 * The AI brain: steer toward a point ahead on the racing line, brake for corners that are
 * too tight for the current speed, and use a little rubber-banding so the field stays close.
 */
export function aiInput(race, driver) {
  const car = driver.car;
  const track = race.track;
  const speed = carSpeed(car);
  const lookahead = 90 + speed * 0.55;
  const target = sampleAt(track, car.dist + lookahead);
  // The racing line cuts the corner: pull the target toward the inside on approach.
  const curveAhead = sampleAt(track, car.dist + lookahead * 1.6).curvature;
  const inside = curveAhead > 0.001 ? 1 : curveAhead < -0.001 ? -1 : 0;
  const lateral = clamp(driver.lineOffset - inside * 26, -44, 44);
  const tx = target.x - Math.sin(target.heading) * lateral;
  const ty = target.y + Math.cos(target.heading) * lateral;
  const want = Math.atan2(ty - car.y, tx - car.x);
  const steer = clamp(angleDiff(want, car.heading) * 2.4, -1, 1);

  // Corner speed: v = sqrt(a_lat / |curvature|), with a_lat the sideways grip budget.
  const cornerSpeed = Math.abs(curveAhead) > 0.0004
    ? Math.sqrt(1500 / Math.abs(curveAhead))
    : 640;
  let throttle = 1;
  if (speed > cornerSpeed * driver.skill) throttle = speed > cornerSpeed * 1.15 ? -0.7 : 0.15;
  // Rubber-band: rivals behind the player get a small top-speed lift, leaders a small cut.
  const playerProgress = absoluteProgress(race.player, track);
  const myProgress = absoluteProgress(driver, track);
  let topBoost = 0;
  if (!driver.isPlayer) {
    if (myProgress < playerProgress - 500) topBoost = RUBBER.behind;
    else if (myProgress > playerProgress + 500) topBoost = -RUBBER.ahead;
  }
  return { throttle, steer, drift: false, topBoost };
}

/**
 * One fixed step of the race. `playerInput` drives the player car; rivals drive themselves.
 * Returns an event bitmask for the caller (sound, HUD messages).
 */
export function stepRace(race, playerInput, dt) {
  let events = 0;
  if (race.phase === 'countdown') {
    race.countdown -= dt;
    const tick = Math.ceil(race.countdown);
    if (tick < race.countdownBeep && tick > 0) {
      race.countdownBeep = tick;
    }
    if (race.countdown <= 0) {
      race.phase = 'race';
      race.time = 0;
      for (const d of race.drivers) {
        d.lapStart = 0;
        d.lastDist = d.car.dist;
      }
    }
    return events;
  }
  if (race.phase !== 'race') return events;

  race.time += dt;
  const track = race.track;

  for (const driver of race.drivers) {
    const car = driver.car;
    let input;
    if (driver.isPlayer) input = playerInput;
    else {
      input = aiInput(race, driver);
      // Rubber-band through the car's top-speed stat for this step only.
      car.stats.top = clamp((car.stats.top ?? 1) + input.topBoost * 0.016, 0.9, 1.08);
    }
    const carEvents = stepCar(car, input, track, dt);
    if (driver.isPlayer) {
      if (carEvents & EVENT_SCRAPE) events |= RACE_EVENT_SCRAPE;
      if (carEvents & EVENT_PAD) events |= RACE_EVENT_PAD;
    }
    // Drifting fills the boost meter; a full meter fires automatically.
    if (car.drifting) {
      driver.boost = Math.min(1, driver.boost + 0.55 * dt);
      if (driver.boost >= 1) {
        driver.boost = 0;
        car.boostTimer = 2.2;
        if (driver.isPlayer) events |= RACE_EVENT_PAD;
      }
    } else {
      driver.boost = Math.max(0, driver.boost - 0.05 * dt);
    }

    // Progress and lap counting.
    const dist = car.dist;
    let delta = dist - driver.lastDist;
    if (delta < -track.total / 2) delta += track.total;
    if (delta > track.total / 2) delta -= track.total;
    driver.lastDist = dist;
    driver.progress += delta;
    if (delta < -2) driver.wrongWay += dt;
    else driver.wrongWay = 0;

    // Gates in order.
    for (let g = 0; g < GATES.length; g += 1) {
      if (driver.gates === g && dist >= GATES[g] * track.total && dist < (GATES[g] + 0.1) * track.total) {
        driver.gates = g + 1;
      }
    }
    // Start line: a lap counts only with all three gates passed since the last crossing.
    const crossed = driver.progress >= (driver.lap + 1) * track.total;
    if (crossed && driver.gates === GATES.length) {
      driver.lap += 1;
      driver.gates = 0;
      const lapTime = race.time - driver.lapStart;
      driver.lapStart = race.time;
      if (lapTime > 5) {
        driver.lapTimes.push(lapTime);
        if (!driver.bestLap || lapTime < driver.bestLap) driver.bestLap = lapTime;
      }
      if (driver.isPlayer) {
        events |= RACE_EVENT_LAP;
        if (driver.lap === LAPS) {
          events |= RACE_EVENT_FINISH;
        } else if (driver.lap === LAPS - 1) {
          events |= RACE_EVENT_FINAL_LAP;
        }
      }
      if (driver.lap >= LAPS && !driver.finished) {
        driver.finished = true;
        driver.finishTime = race.time;
      }
    } else if (crossed) {
      // Crossed the line without the gates: hold the lap, re-arm at the first gate.
      driver.progress = driver.lap * track.total + dist;
      driver.gates = 0;
    }
  }

  // Car-to-car bumps.
  for (let i = 0; i < race.drivers.length; i += 1) {
    for (let j = i + 1; j < race.drivers.length; j += 1) {
      collideCars(race.drivers[i].car, race.drivers[j].car);
    }
  }

  sortPositions(race);

  if (race.player.finished && !race.finished) {
    race.finished = true;
    race.finishDelay = 14;
    race.phase = 'finishing';
  }
  return events;
}

/** After the player finishes, rivals keep racing briefly, then the results are final. */
export function stepFinishing(race, dt) {
  race.finishDelay -= dt;
  race.time += dt;
  const idle = { throttle: 0, steer: 0, drift: false };
  for (const driver of race.drivers) {
    if (driver.finished) continue;
    const input = aiInput(race, driver);
    stepCar(driver.car, input, race.track, dt);
    const dist = driver.car.dist;
    let delta = dist - driver.lastDist;
    if (delta < -race.track.total / 2) delta += race.track.total;
    if (delta > race.track.total / 2) delta -= race.track.total;
    driver.lastDist = dist;
    driver.progress += delta;
    if (driver.progress >= (driver.lap + 1) * race.track.total && driver.gates === GATES.length) {
      driver.lap += 1;
      driver.gates = 0;
      if (driver.lap >= LAPS) {
        driver.finished = true;
        driver.finishTime = race.time;
      }
    }
  }
  sortPositions(race);
  if (race.finishDelay <= 0) race.phase = 'results';
  return race.phase;
}

export { STEP };
