// Headless logic tests for Sunset Coast Grand Prix (Node, no browser): track geometry,
// determinism, lap counting, and a full autopilot race on every circuit. Run: node test-logic.mjs
import { TRACKS, buildTrack, minSelfDistance, TRACK_WIDTH, sampleAt } from './game/src/tracks.js';
import { createRandom } from './game/src/random.js';
import { createRace, stepRace, stepFinishing, aiInput, sortPositions } from './game/src/race.js';
import { createCar, stepCar, carSpeed } from './game/src/physics.js';
import { CARS, STEP } from './game/src/config.js';

let failures = 0;
function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures += 1;
}

function raceSnapshot(race) {
  return race.drivers.map((d) => [d.car.x, d.car.y, d.car.heading, d.lap, d.progress].map((v) => Math.round(v * 1000) / 1000));
}

// 1. Every track: sane length, no self-intersection closer than a track width.
for (const def of TRACKS) {
  const track = buildTrack(def);
  const self = minSelfDistance(track);
  check(`track ${def.id}: length ${Math.round(track.total)} px in range`, track.total > 4000 && track.total < 20000, `total=${Math.round(track.total)}`);
  check(`track ${def.id}: no self-intersection`, self.min > TRACK_WIDTH, `min gap ${Math.round(self.min)} px`);
  check(`track ${def.id}: ${track.samples.length} samples`, track.samples.length > 500);
}

// 2. Physics: a car following the racing line accelerates toward its top speed, the wall
// clamps it, and off-road driving is slower than on-road.
function followInput(track, car, lateralOffset) {
  const target = sampleAt(track, car.dist + 160);
  const tx = target.x - Math.sin(target.heading) * lateralOffset;
  const ty = target.y + Math.cos(target.heading) * lateralOffset;
  const want = Math.atan2(ty - car.y, tx - car.x);
  let d = want - car.heading;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return { throttle: 1, steer: Math.max(-1, Math.min(1, d * 2.4)), drift: false };
}

{
  const track = buildTrack(TRACKS[0]);
  const car = createCar(track.start.x, track.start.y, track.startHeading, CARS[0]);
  for (let i = 0; i < 600; i += 1) stepCar(car, followInput(track, car, 0), track, STEP);
  check('physics: reaches near top speed on the straight', carSpeed(car) > 480, `${Math.round(carSpeed(car))} px/s`);
  // Point it at the wall and hold the throttle: it must stay on the tarmac's edge.
  const wall = createCar(track.start.x, track.start.y, track.startHeading + Math.PI / 2, CARS[0]);
  let maxLat = 0;
  for (let i = 0; i < 600; i += 1) {
    stepCar(wall, { throttle: 1, steer: 0, drift: false }, track, STEP);
    maxLat = Math.max(maxLat, Math.abs(wall.lateral));
  }
  check('physics: wall clamps lateral offset', maxLat <= 75 + 90 + 12, `max |lateral| ${Math.round(maxLat)} px`);
  // Off-road: drive parallel to the track, 120 px off the centreline (in the grass runoff),
  // and compare speed.
  const off = createCar(track.start.x, track.start.y, track.startHeading, CARS[0]);
  off.x += 120;
  off.y += 120;
  let offroadSeen = false;
  for (let i = 0; i < 600; i += 1) {
    stepCar(off, followInput(track, off, 120), track, STEP);
    if (off.offroad) offroadSeen = true;
  }
  check('physics: off-road driving is flagged', offroadSeen);
  check('physics: off-road top speed is capped', carSpeed(off) > 150 && carSpeed(off) < 300, `${Math.round(carSpeed(off))} px/s`);
}

// 3. Determinism: two races from the same seed are identical after 20 s of driving.
function runRace(seed, seconds) {
  const race = createRace(TRACKS[0], CARS[1], createRandom(seed));
  const steps = Math.round(seconds / STEP);
  for (let i = 0; i < steps; i += 1) {
    stepRace(race, aiInput(race, race.player), STEP);
    if (race.phase === 'finishing') stepFinishing(race, STEP);
  }
  return race;
}
{
  const a = runRace(7, 20);
  const b = runRace(7, 20);
  check('determinism: same seed, same positions after 20 s', JSON.stringify(raceSnapshot(a)) === JSON.stringify(raceSnapshot(b)));
  const c = runRace(8, 20);
  check('determinism: a different seed changes the race', JSON.stringify(raceSnapshot(a)) !== JSON.stringify(raceSnapshot(c)));
}

// 4. A full autopilot race on every circuit: the player finishes 3 laps, laps are timed,
// positions are assigned, and no car state ever goes NaN.
for (const def of TRACKS) {
  const race = createRace(def, CARS[1], createRandom(7));
  let steps = 0;
  let finished = false;
  while (steps < 60 * 300 && !finished) {
    stepRace(race, aiInput(race, race.player), STEP);
    if (race.phase === 'finishing') stepFinishing(race, STEP);
    if (race.phase === 'results') finished = true;
    steps += 1;
  }
  const p = race.player;
  const nan = race.drivers.some((d) => !Number.isFinite(d.car.x) || !Number.isFinite(d.car.y) || !Number.isFinite(d.car.heading));
  check(`race ${def.id}: player finishes 3 laps`, p.finished && p.lap >= 3, `laps=${p.lap} time=${p.finishTime.toFixed(1)}s steps=${steps}`);
  check(`race ${def.id}: lap times recorded`, p.lapTimes.length === 3 && p.lapTimes.every((t) => t > 5 && t < 300), p.lapTimes.map((t) => t.toFixed(1)).join(', '));
  check(`race ${def.id}: positions 1..8 assigned`, new Set(race.drivers.map((d) => d.position)).size === 8);
  check(`race ${def.id}: no NaN in car state`, !nan);
  const order = sortPositions(race).map((d) => (d.isPlayer ? 'YOU' : 'AI')).join(',');
  console.log(`      ${def.id}: race time ${race.time.toFixed(1)}s, player ${p.position}/8, order ${order}`);
  const laps = race.drivers.map((d) => `${d.isPlayer ? 'YOU' : 'AI'}:${d.bestLap ? d.bestLap.toFixed(1) : '—'}`).join(' ');
  console.log(`      best laps: ${laps}`);
}

console.log(failures === 0 ? '\nALL TESTS PASSED' : `\n${failures} TEST(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
