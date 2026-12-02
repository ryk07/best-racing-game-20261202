// Car physics: one arcade model shared by the player and the AI. A car has a position, a
// heading and a velocity vector; the velocity is split into forward and sideways parts each
// step, so drifting (low sideways grip, faster steering) and off-road driving (low top speed,
// soft grip) fall out of the same few numbers. Nothing here touches the DOM or the canvas,
// so the logic tests can import it directly.

import { CAR, PAD } from './config.js';
import { HALF_WIDTH, nearestSample } from './tracks.js';

export const EVENT_SCRAPE = 1;
export const EVENT_PAD = 2;

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

/** A fresh car state at (x, y) facing `heading`, with `stats` from config.CARS. */
export function createCar(x, y, heading, stats) {
  return {
    x, y, heading,
    vx: 0, vy: 0,
    stats,
    offroad: false,
    drifting: false,
    boostTimer: 0,
    padTimer: 0,
    slowTimer: 0,
    scrapeTimer: 0,
    /** Nearest centreline sample index, kept between steps. */
    near: 0,
    /** Signed px off the centreline at the nearest sample. */
    lateral: 0,
    /** Distance along the loop at the nearest sample. */
    dist: 0,
  };
}

/**
 * One fixed step. `input` is { throttle: -1..1, steer: -1..1, drift: bool }.
 * Returns an event bitmask (EVENT_SCRAPE when the wall is hit, EVENT_PAD on a boost pad).
 */
export function stepCar(car, input, track, dt) {
  let events = 0;
  const s = car.stats;
  const fwdX = Math.cos(car.heading);
  const fwdY = Math.sin(car.heading);
  const rgtX = -fwdY;
  const rgtY = fwdX;

  let fSpeed = car.vx * fwdX + car.vy * fwdY;
  let lSpeed = car.vx * rgtX + car.vy * rgtY;

  const near = nearestSample(track, car.x, car.y, car.near);
  car.near = near.index;
  car.lateral = near.lateral;
  car.dist = near.dist;
  car.offroad = Math.abs(near.lateral) > HALF_WIDTH;

  // Top speed: car stat, boost, pads, and the off-road penalty.
  let top = CAR.topSpeed * s.top;
  if (car.boostTimer > 0) top *= CAR.boostTop;
  if (car.padTimer > 0) top += PAD.boost;
  if (car.offroad) top *= CAR.offroadTop;
  if (car.slowTimer > 0) top *= CAR.scrapeSlow;

  // Engine and brakes.
  if (input.throttle > 0) {
    fSpeed += input.throttle * CAR.accel * s.accel * dt * (fSpeed < top ? 1 : 0.25);
  } else if (input.throttle < 0) {
    if (fSpeed > 30) fSpeed += input.throttle * CAR.brake * dt;
    else fSpeed += input.throttle * CAR.accel * 0.55 * dt;
  }
  // Drag grows with the square of speed; rolling drag always applies.
  fSpeed -= fSpeed * Math.abs(fSpeed) * CAR.drag * dt;
  fSpeed -= fSpeed * 0.12 * dt;

  // Steering: full lock at low speed, falling off as speed rises; drifting turns faster.
  const speedFactor = clamp(Math.abs(fSpeed) / CAR.steerFalloff, 0, 1);
  const steerRate = CAR.steerRate * (input.drift ? 1.55 : 1) * s.grip;
  car.heading += input.steer * steerRate * speedFactor * dt * (fSpeed >= 0 ? 1 : -1);

  // Sideways grip: tarmac holds the car, drifting and dirt let it slide.
  let grip = CAR.grip * s.grip;
  if (input.drift && Math.abs(fSpeed) > 120) grip = CAR.driftGrip * s.drift;
  else if (car.offroad) grip = CAR.offroadGrip;
  lSpeed *= Math.exp(-grip * dt);
  car.drifting = input.drift && Math.abs(fSpeed) > 120 && Math.abs(lSpeed) > 40;

  // Clamp to top speed / reverse speed.
  if (fSpeed > top) fSpeed = top;
  if (fSpeed < -CAR.reverseSpeed) fSpeed = -CAR.reverseSpeed;

  // Recompose the velocity from the (possibly turned) heading.
  const nFwdX = Math.cos(car.heading);
  const nFwdY = Math.sin(car.heading);
  const nRgtX = -nFwdY;
  const nRgtY = nFwdX;
  car.vx = nFwdX * fSpeed + nRgtX * lSpeed;
  car.vy = nFwdY * fSpeed + nRgtY * lSpeed;

  car.x += car.vx * dt;
  car.y += car.vy * dt;

  // Walls: the tarmac ends HALF_WIDTH + 90 px from the centreline. The grass runoff between
  // the tarmac and the wall is slow driving; past it the car is pushed back, loses its
  // sideways slide and a chunk of speed, and sparks fly.
  const after = nearestSample(track, car.x, car.y, car.near);
  car.near = after.index;
  car.lateral = after.lateral;
  car.dist = after.dist;
  const limit = HALF_WIDTH + 90;
  if (Math.abs(after.lateral) > limit) {
    const sgn = after.lateral > 0 ? 1 : -1;
    const over = Math.abs(after.lateral) - limit;
    const sample = track.samples[after.index];
    car.x -= -Math.sin(sample.heading) * sgn * over;
    car.y -= Math.cos(sample.heading) * sgn * over;
    // A fresh impact costs a chunk of speed; grinding along the wall after it costs
    // little, so a car can slide along the wall and recover instead of stalling there.
    const fresh = car.scrapeTimer <= 0;
    const loss = fresh ? CAR.scrapeLoss : 0.94;
    const f2 = car.vx * nFwdX + car.vy * nFwdY;
    car.vx = nFwdX * f2 * loss;
    car.vy = nFwdY * f2 * loss;
    if (fresh) car.slowTimer = 0.6;
    car.scrapeTimer = 0.35;
    events |= EVENT_SCRAPE;
  }

  if (car.boostTimer > 0) car.boostTimer -= dt;
  if (car.padTimer > 0) car.padTimer -= dt;
  if (car.slowTimer > 0) car.slowTimer -= dt;
  if (car.scrapeTimer > 0) car.scrapeTimer -= dt;

  // Boost pads: crossing one (within a few px of its distance, on the tarmac) fires a burst.
  for (const pad of track.pads) {
    if (pad.taken) continue;
    const dd = Math.abs(car.dist - pad.dist);
    if (dd < 14 && Math.abs(car.lateral) < HALF_WIDTH) {
      pad.taken = true;
      car.padTimer = PAD.seconds;
      events |= EVENT_PAD;
    }
  }
  return events;
}

/** Speed of the car in px/s (always positive). */
export function carSpeed(car) {
  return Math.hypot(car.vx, car.vy);
}

/** Display speed in km/h: 0.4 km/h per px/s, so top speed reads as 240 km/h. */
export function displayKmh(car) {
  return Math.round(carSpeed(car) * 0.4);
}

/**
 * Push two overlapping cars apart and swap a little of their speed along the line between
 * them, so the pack can bump without passing through each other.
 */
export function collideCars(a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const d = Math.hypot(dx, dy);
  const min = CAR.length * 0.82;
  if (d >= min || d === 0) return;
  const nx = dx / d;
  const ny = dy / d;
  const overlap = (min - d) / 2;
  a.x -= nx * overlap;
  a.y -= ny * overlap;
  b.x += nx * overlap;
  b.y += ny * overlap;
  const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
  if (rel < 0) {
    const push = -rel * 0.45;
    a.vx -= nx * push;
    a.vy -= ny * push;
    b.vx += nx * push;
    b.vy += ny * push;
  }
}
