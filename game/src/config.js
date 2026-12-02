// Every tuning number in one place. The world is measured in pixels; the renderer scales a
// fixed 1280x720 view to the window, so no rule below depends on the screen size.
//
// Speeds are px/s. The speedometer shows km/h at 0.4 per px/s, so 600 px/s reads as 240.

export const VIEW = { width: 1280, height: 720 };

/** The simulation's fixed step, in seconds: 60 updates a second whatever the display's rate. */
export const STEP = 1 / 60;

/** Laps in a race, and the race's rival count (player + 7 rivals = 8 cars). */
export const LAPS = 3;
export const RIVALS = 7;

/** How far ahead of a car the camera looks, in px, so the road ahead stays visible. */
export const CAMERA_LOOKAHEAD = 130;

/** Car physics: one set of numbers, scaled per car by its own stats. */
export const CAR = {
  length: 46,
  width: 24,
  /** px/s^2 of engine force at full throttle. */
  accel: 430,
  /** px/s^2 of braking. */
  brake: 760,
  /** px/s^2 of rolling drag at full speed (quadratic). */
  drag: 0.00095,
  /** Top speed on tarmac, px/s, before the car's own multiplier. */
  topSpeed: 600,
  /** Top speed in reverse. */
  reverseSpeed: 170,
  /** rad/s of steering at full lock and low speed. */
  steerRate: 2.9,
  /** Speed (px/s) above which steering starts to fall off. */
  steerFalloff: 260,
  /** How fast sideways slide dies out: 8/s on tarmac, lower when drifting or off-road. */
  grip: 8.0,
  driftGrip: 2.4,
  offroadGrip: 5.0,
  /** Top-speed multiplier while off the tarmac. */
  offroadTop: 0.45,
  /** Drift builds boost; a full meter fires automatically for a short burst. */
  boostGain: 0.55,
  boostSeconds: 2.2,
  boostTop: 1.28,
  /** Speed lost on a wall scrape, and how long the car is slowed after one. */
  scrapeLoss: 0.72,
  scrapeSlow: 0.55,
};

/** Boost pads painted on the tarmac: a pad adds this speed for this long. */
export const PAD = { boost: 260, seconds: 1.1 };

/** Rubber-banding: rivals behind the player gain up to this, rivals ahead lose up to this. */
export const RUBBER = { behind: 0.07, ahead: 0.05 };

/** Where the best lap per track is kept between visits (this browser only). */
export const BEST_KEY = 'sunset-coast-grand-prix.best';

export const PALETTE = {
  page: '#10131c',
  panel: '#171b28ee',
  panelEdge: '#3a4157',
  text: '#f4f1e6',
  muted: '#9aa3b8',
  gold: '#f2c94c',
  red: '#e5534b',
  green: '#58c184',
};

/** The four cars the player can pick. Each plays differently: top speed, acceleration,
// grip and drift are traded against each other, and each has its own silhouette and livery. */
export const CARS = [
  {
    id: 'komet',
    name: 'Komet R',
    blurb: 'Balanced coupe — quick everywhere, forgiving in the corners.',
    body: '#e5534b', trim: '#f4f1e6', accent: '#2b2f3d',
    top: 1.0, accel: 1.0, grip: 1.0, drift: 1.0,
    shape: 'coupe',
  },
  {
    id: 'falcon',
    name: 'Falcon S',
    blurb: 'Long-tail speedster — fastest on the straights, wide in the hairpins.',
    body: '#3f7de0', trim: '#f2c94c', accent: '#10131c',
    top: 1.12, accel: 0.9, grip: 0.92, drift: 0.9,
    shape: 'speedster',
  },
  {
    id: 'terrapin',
    name: 'Terrapin GT',
    blurb: 'Grippy tourer — sticks to the tarmac, brakes late, drifts little.',
    body: '#58c184', trim: '#10131c', accent: '#f4f1e6',
    top: 0.94, accel: 1.05, grip: 1.22, drift: 0.7,
    shape: 'tourer',
  },
  {
    id: 'banteng',
    name: 'Banteng X',
    blurb: 'Muscle brute — launches hard and slides far, if you can hold it.',
    body: '#f28c2e', trim: '#2b2f3d', accent: '#f4f1e6',
    top: 1.02, accel: 1.18, grip: 0.85, drift: 1.35,
    shape: 'muscle',
  },
];

/** Rival liveries: eight cars on the grid, told apart by colour and number. */
export const RIVAL_COLORS = [
  { body: '#e5534b', trim: '#f4f1e6' },
  { body: '#3f7de0', trim: '#f2c94c' },
  { body: '#58c184', trim: '#10131c' },
  { body: '#f28c2e', trim: '#2b2f3d' },
  { body: '#9b6dd6', trim: '#f4f1e6' },
  { body: '#e06ba8', trim: '#10131c' },
  { body: '#3fc3c9', trim: '#10131c' },
  { body: '#c9c9c9', trim: '#e5534b' },
];

export const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';
