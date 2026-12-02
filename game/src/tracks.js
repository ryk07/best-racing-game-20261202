// The three circuits. Each is a closed loop of control points run through a Catmull-Rom
// spline and sampled every few pixels; the race logic only ever sees the samples (x, y,
// heading, distance along the loop, curvature), so the tracks stay data, not code.
//
// World space is roughly 3400 x 2400 px per track. Track width is 150 px (half-width 75).
// Boost pads sit at fixed distances along the loop; decor is scattered deterministically
// off the tarmac by the track's seed.

export const TRACK_WIDTH = 150;
export const HALF_WIDTH = TRACK_WIDTH / 2;
/** How far apart, in px, the spline is sampled. */
export const SAMPLE_STEP = 6;

export const TRACKS = [
  {
    id: 'harbor',
    name: 'Harbor Loop',
    blurb: 'Sunset harbourfront — fast sweepers, one tight hairpin, a long final straight.',
    laps: 3,
    seed: 101,
    ground: '#3d6b35',
    groundDark: '#355e2e',
    asphalt: '#33363e',
    asphaltEdge: '#262932',
    curbA: '#e8e4d8',
    curbB: '#c0392b',
    line: '#e8e4d8',
    decor: 'palms',
    pads: [0.22, 0.58],
    points: [
      [520, 720], [1350, 430], [2250, 460], [2830, 780], [2920, 1320],
      [2520, 1720], [1780, 1900], [980, 1760], [470, 1320],
    ],
  },
  {
    id: 'canyon',
    name: 'Canyon Switchbacks',
    blurb: 'Dusty switchbacks — brake early, carry speed through the S-curves, mind the drop.',
    laps: 3,
    seed: 202,
    ground: '#8a6a45',
    groundDark: '#7a5c3a',
    asphalt: '#3a3630',
    asphaltEdge: '#2b2823',
    curbA: '#efe6c8',
    curbB: '#b3541e',
    line: '#efe6c8',
    decor: 'cacti',
    pads: [0.3, 0.72],
    points: [
      [620, 620], [1520, 500], [2320, 760], [2900, 660], [3100, 1220],
      [2600, 1620], [2800, 2020], [1900, 2120], [1100, 1920], [700, 1520],
      [1020, 1120], [560, 960],
    ],
  },
  {
    id: 'marina',
    name: 'Neon Marina',
    blurb: 'Night street circuit — neon curbs, a flick-flack chicane and a tunnel of lights.',
    laps: 3,
    seed: 303,
    ground: '#1d2436',
    groundDark: '#182030',
    asphalt: '#2e3242',
    asphaltEdge: '#222634',
    curbA: '#f2c94c',
    curbB: '#2f6fd6',
    line: '#dfe6ff',
    decor: 'lights',
    pads: [0.18, 0.5, 0.85],
    points: [
      [520, 820], [1220, 520], [2120, 560], [2720, 920], [2900, 1420],
      [2400, 1720], [2500, 2060], [1600, 2120], [900, 1920], [620, 1420],
      [1120, 1220], [920, 920],
    ],
  },
];

/** Sample a closed Catmull-Rom spline through `points` every ~SAMPLE_STEP px. */
function sampleSpline(points) {
  const n = points.length;
  const dense = [];
  for (let i = 0; i < n; i += 1) {
    const p0 = points[(i - 1 + n) % n];
    const p1 = points[i];
    const p2 = points[(i + 1) % n];
    const p3 = points[(i + 2) % n];
    const segLen = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
    const steps = Math.max(4, Math.ceil(segLen / SAMPLE_STEP));
    for (let s = 0; s < steps; s += 1) {
      const t = s / steps;
      const t2 = t * t;
      const t3 = t2 * t;
      const x = 0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
      const y = 0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
      dense.push([x, y]);
    }
  }
  return dense;
}

/**
 * Build a track's runtime shape: sampled centreline with heading, cumulative distance and
 * curvature per sample, total length, start pose, grid slots and boost-pad positions.
 */
export function buildTrack(def) {
  const raw = sampleSpline(def.points);
  const samples = [];
  let length = 0;
  for (let i = 0; i < raw.length; i += 1) {
    const [x, y] = raw[i];
    const [nx, ny] = raw[(i + 1) % raw.length];
    const heading = Math.atan2(ny - y, nx - x);
    if (i > 0) length += Math.hypot(x - raw[i - 1][0], y - raw[i - 1][1]);
    samples.push({ x, y, heading, dist: length });
  }
  const total = length + Math.hypot(raw[0][0] - raw[raw.length - 1][0], raw[0][1] - raw[raw.length - 1][1]);
  // Close the loop's distances and compute curvature from heading change.
  for (let i = 0; i < samples.length; i += 1) {
    const prev = samples[(i - 1 + samples.length) % samples.length];
    const next = samples[(i + 1) % samples.length];
    let dh = next.heading - prev.heading;
    while (dh > Math.PI) dh -= 2 * Math.PI;
    while (dh < -Math.PI) dh += 2 * Math.PI;
    samples[i].curvature = dh / (2 * SAMPLE_STEP);
    samples[i].dist = i === 0 ? 0 : samples[i].dist;
  }
  // Rescale distances so the last sample ends exactly at total (the closing segment).
  const scale = total / (samples[samples.length - 1].dist || 1);
  for (const s of samples) s.dist *= scale;

  const start = samples[0];
  const startHeading = start.heading;
  // Grid slots: two columns behind the start line, player at the back of the grid.
  const grid = [];
  for (let slot = 0; slot < 8; slot += 1) {
    const row = Math.floor(slot / 2);
    const col = slot % 2 === 0 ? -1 : 1;
    const back = 70 + row * 70;
    const gx = start.x - Math.cos(startHeading) * back - Math.sin(startHeading) * col * 38;
    const gy = start.y - Math.sin(startHeading) * back + Math.cos(startHeading) * col * 38;
    grid.push({ x: gx, y: gy, heading: startHeading });
  }
  const pads = def.pads.map((frac) => ({ dist: frac * total, taken: false }));
  return { def, samples, total, start, startHeading, grid, pads };
}

/** The sample at a distance along the loop (wraps). */
export function sampleAt(track, dist) {
  const d = ((dist % track.total) + track.total) % track.total;
  const samples = track.samples;
  let lo = 0;
  let hi = samples.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (samples[mid].dist <= d) lo = mid;
    else hi = mid - 1;
  }
  return samples[lo];
}

/**
 * Nearest centreline sample to (x, y), searching around `hint` (the last known index) so a
 * car that jumps across the loop is never teleported to the wrong side of the track.
 * Returns { index, dist, lateral } where lateral is signed px off the centreline.
 */
export function nearestSample(track, x, y, hint) {
  const samples = track.samples;
  const n = samples.length;
  let best = hint;
  let bestD = Infinity;
  const window = 90;
  for (let k = -window; k <= window; k += 1) {
    const i = (((hint + k) % n) + n) % n;
    const s = samples[i];
    const dx = s.x - x;
    const dy = s.y - y;
    const d = dx * dx + dy * dy;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  const s = samples[best];
  const lateral = (x - s.x) * -Math.sin(s.heading) + (y - s.y) * Math.cos(s.heading);
  return { index: best, dist: s.dist, lateral, gap: Math.sqrt(bestD) };
}

/** Smallest distance between two samples far apart along the loop (a genuine self-approach,
 * not two neighbours on a tight bend): pairs closer than 4 track widths along the loop are
 * the same stretch of road, not a self-intersection. */
export function minSelfDistance(track) {
  const samples = track.samples;
  const n = samples.length;
  const minAlong = 4 * TRACK_WIDTH;
  let min = Infinity;
  let pair = null;
  for (let i = 0; i < n; i += 1) {
    for (let j = i + 1; j < n; j += 1) {
      const along = Math.min(j - i, n - (j - i)) * SAMPLE_STEP;
      if (along < minAlong) continue;
      const dx = samples[i].x - samples[j].x;
      const dy = samples[i].y - samples[j].y;
      const d = dx * dx + dy * dy;
      if (d < min) {
        min = d;
        pair = [i, j];
      }
    }
  }
  return { min: Math.sqrt(min), pair };
}
