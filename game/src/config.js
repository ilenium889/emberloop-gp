// Every tuning number, colour and track layout in one place. The playfield is a fixed
// 1280x720 logical area; the renderer scales it to the window, so no rule below depends on
// the screen size. The whole circuit fits on screen at once: the race is read from one frame.

export const FIELD = { width: 1280, height: 720 };

/** The simulation's fixed step, in seconds: 60 updates a second whatever the display's rate. */
export const STEP = 1 / 60;

/** A race is this many laps of the circuit. */
export const RACE_LAPS = 4;

/** Cars in the field, player included. */
export const FIELD_SIZE = 5;

/** Half the drivable width of the track, in pixels. */
export const TRACK_HALF_WIDTH = 56;

/** How far a car may stray past the edge before the wall stops it. */
export const RUNOFF = 14;

/** The three cars to pick from: they really drive differently. */
export const CARS = [
  {
    id: 'comet',
    name: 'Comet',
    blurb: 'Balanced — quick off the line, steady in the bends',
    color: '#ffcf3d',
    dark: '#c78d12',
    accel: 400,
    topSpeed: 440,
    grip: 8.5,
    steer: 2.9,
    brake: 760,
  },
  {
    id: 'boulder',
    name: 'Boulder',
    blurb: 'Heavy bruiser — slow to wake, fastest on the straights',
    color: '#ff5a4e',
    dark: '#a92c22',
    accel: 330,
    topSpeed: 490,
    grip: 7.2,
    steer: 2.45,
    brake: 700,
  },
  {
    id: 'wasp',
    name: 'Wasp',
    blurb: 'Featherweight — darts through hairpins, tops out early',
    color: '#4fc3f7',
    dark: '#1d6fa8',
    accel: 480,
    topSpeed: 410,
    grip: 10.5,
    steer: 3.4,
    brake: 820,
  },
];

/** The AI field: name, colour and skill (1 is the sharpest). */
export const RIVALS = [
  { name: 'VEX', color: '#b388ff', dark: '#6d4fc2', skill: 0.97 },
  { name: 'JUNO', color: '#69f0ae', dark: '#2e9e6b', skill: 0.93 },
  { name: 'ORIN', color: '#ff8a65', dark: '#b4502e', skill: 0.89 },
  { name: 'MIRA', color: '#f48fb1', dark: '#a94e74', skill: 0.85 },
];

/** Two circuits. Same rules, different shapes: one flowing, one all hairpins. */
export const TRACKS = [
  {
    id: 'ember-loop',
    name: 'Ember Loop',
    blurb: 'Fast and flowing — brake late, carry speed through the sweeps',
    points: [
      [640, 118], [905, 108], [1108, 178], [1162, 356], [1078, 522],
      [882, 602], [702, 560], [562, 622], [362, 600], [182, 522],
      [120, 342], [222, 178], [422, 128],
    ],
  },
  {
    id: 'serpent-pass',
    name: 'Serpent Pass',
    blurb: 'Tight and twisty — hairpins punish late braking',
    points: [
      [640, 116], [920, 120], [1120, 210], [1000, 300], [1150, 380],
      [1060, 560], [830, 610], [700, 480], [520, 600], [300, 580],
      [180, 430], [330, 330], [150, 220], [380, 130],
    ],
  },
];

export const PALETTE = {
  backdrop: '#10131a',
  grass: '#2e6b34',
  grassDark: '#27592c',
  grassLight: '#35803c',
  dirt: '#7a5c38',
  asphalt: '#3a3f47',
  asphaltDark: '#33373e',
  edge: '#e8e8e8',
  kerbRed: '#d43d2f',
  kerbWhite: '#f2f2f2',
  centre: '#f5d76e',
  startWhite: '#f8f8f8',
  startDark: '#16181d',
  panel: '#171b23',
  panelEdge: '#2c3340',
  text: '#f2f4f7',
  muted: '#9aa3b2',
  gold: '#f2c94c',
  speed: '#7CFC9A',
  danger: '#ff6b5e',
  sky: '#1b1f2a',
};

export const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

/** Where the best lap and best result are kept between visits (this browser only). */
export const BEST_KEY = 'emberloop-gp.best';
