// Boot and the one loop: input is read every frame, the race advances in fixed 1/60 s steps
// (several in a slow frame, none in a fast one), and the renderer paints what is there. The
// game moves between five screens: title, countdown, race, paused and results.
//
// ?seed=N fixes the race. ?track=N and ?car=N pick the circuit and the car.
// ?shot=start|race|drift|finish (with &seed=N) stages that scene instead of running the loop,
// paints it twice and sets window.__shotReady for a screenshot.
// ?autodrive=N runs N seconds of autopilot racing, then reports the result in
// window.__autodrive and the page title, for headless self-tests.
import { BEST_KEY, CARS, STEP, TRACKS } from './config.js';
import { createRandom } from './random.js';
import { createRace, EVENT_FINISH, EVENT_LAP, EVENT_SCRAPE } from './race.js';
import { ACTION_CONFIRM, ACTION_PAUSE, createInput } from './input.js';
import { createAudio } from './audio.js';
import { createRenderer, SCREEN_COUNTDOWN, SCREEN_PAUSED, SCREEN_RACE, SCREEN_RESULTS, SCREEN_TITLE } from './render.js';
import { stageShot } from './shots.js';
import { driveAutopilot } from './ai.js';

/** The longest frame the loop catches up on; a longer stall (a hidden tab) is dropped, not replayed. */
const MAX_FRAME = 0.25;
/** Seconds after the flag before the results screen opens. */
const RESULTS_DELAY = 1.4;

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);
const trackParam = Number.parseInt(params.get('track') ?? '0', 10);
const carParam = Number.parseInt(params.get('car') ?? '0', 10);
const autodriveParam = Number.parseFloat(params.get('autodrive') ?? '');

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const renderer = createRenderer(canvas);
const audio = createAudio();
const selection = {
  track: Number.isInteger(trackParam) && trackParam >= 0 && trackParam < TRACKS.length ? trackParam : 0,
  car: Number.isInteger(carParam) && carParam >= 0 && carParam < CARS.length ? carParam : 0,
};
const random = createRandom(seed);

function readBest() {
  try {
    return Number.parseFloat(window.localStorage.getItem(BEST_KEY) ?? '0') || 0;
  } catch {
    return 0;
  }
}

function saveBest(value) {
  try {
    window.localStorage.setItem(BEST_KEY, String(value));
  } catch {
    // Storage can be off (private windows): the best lap then lasts this visit only.
  }
}

let race = createRace(TRACKS[selection.track], selection.car, random);
let best = readBest();

function rebuildRace() {
  race = createRace(TRACKS[selection.track], selection.car, random);
}

function runShot(name) {
  const scene = stageShot(name, race);
  window.__shotInfo = {
    name,
    screen: scene.screen,
    lap: race.state.player.lap,
    position: race.state.player.position,
    speed: Math.round(race.state.player.car.speed),
    finished: race.state.player.finished,
  };
  let painted = 0;
  function paint() {
    renderer.draw(race.state, scene.screen, { selection, best: scene.best || best }, 0);
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function runAutodrive(seconds) {
  // Headless self-test: a whole race on autopilot, then report what happened.
  const steps = Math.round(seconds / STEP);
  let events = 0;
  for (let index = 0; index < steps; index += 1) {
    events |= race.step(STEP, driveAutopilot(race.state.player.car, race.state.track));
  }
  renderer.draw(race.state, SCREEN_RACE, { selection, best }, 0);
  const player = race.state.player;
  const result = {
    seconds,
    events,
    playerLap: player.lap,
    playerPosition: player.position,
    playerFinished: player.finished,
    finishTime: player.finishTime,
    bestLap: player.bestLap,
    lapTimes: player.lapTimes,
    positions: race.state.cars.map((c) => ({ name: c.name, lap: c.lap, position: c.position, finished: c.finished })),
    playerSpeed: player.car.speed,
  };
  window.__autodrive = result;
  document.title = `AUTODRIVE ${JSON.stringify(result)}`;
  window.__shotReady = true;
}

function runGame() {
  const input = createInput(canvas);
  let screen = SCREEN_TITLE;
  let accumulator = 0;
  let last = performance.now();
  let resultsTimer = 0;
  let lastCountdownSecond = -1;
  let lastScrapeSound = 0;

  // Screen readers (and anyone watching the page's text) hear the screen changes.
  function announce(message) {
    status.textContent = message;
  }

  function startRace() {
    rebuildRace();
    resultsTimer = 0;
    lastCountdownSecond = -1;
    screen = SCREEN_COUNTDOWN;
    announce(`Race on ${TRACKS[selection.track].name}. Get ready.`);
  }

  function handleTitleClick(point) {
    const field = renderer.toField(point.x, point.y);
    const layout = renderer.titleLayout();
    for (const b of layout.tracks) {
      if (field.x >= b.x && field.x <= b.x + b.w && field.y >= b.y && field.y <= b.y + b.h) {
        selection.track = b.index;
        rebuildRace();
        return;
      }
    }
    for (const b of layout.cars) {
      if (field.x >= b.x && field.x <= b.x + b.w && field.y >= b.y && field.y <= b.y + b.h) {
        selection.car = b.index;
        rebuildRace();
        return;
      }
    }
    const s = layout.start;
    if (field.x >= s.x && field.x <= s.x + s.w && field.y >= s.y && field.y <= s.y + s.h) startRace();
  }

  function handleActions() {
    const actions = input.takeActions();
    const click = input.takeClick();
    if (screen === SCREEN_TITLE) {
      if (click) handleTitleClick(click);
      else if (actions & ACTION_CONFIRM) startRace();
      return;
    }
    if (screen === SCREEN_RESULTS) {
      if (actions & ACTION_CONFIRM) {
        screen = SCREEN_TITLE;
        announce('Emberloop GP. Choose a track and a car.');
      }
      return;
    }
    if (actions & ACTION_PAUSE) {
      if (screen === SCREEN_RACE || screen === SCREEN_COUNTDOWN) {
        screen = SCREEN_PAUSED;
        announce('Paused.');
      } else if (screen === SCREEN_PAUSED) {
        screen = race.state.countdown > 0 ? SCREEN_COUNTDOWN : SCREEN_RACE;
        announce('Racing.');
      }
    }
  }

  function handleMenuKeys(event) {
    if (screen !== SCREEN_TITLE) return;
    if (event.code === 'KeyT') {
      selection.track = (selection.track + 1) % TRACKS.length;
      rebuildRace();
    } else if (event.code === 'KeyC') {
      selection.car = (selection.car + 1) % CARS.length;
      rebuildRace();
    }
  }
  window.addEventListener('keydown', handleMenuKeys);

  function step() {
    const controls = input.drive();
    const events = race.step(STEP, controls);
    const state = race.state;
    audio.engine(state.player.car.speed, controls.throttle);
    if (events & EVENT_LAP) {
      audio.lap();
      if (state.player.bestLap > 0 && (best === 0 || state.player.bestLap < best)) {
        best = state.player.bestLap;
        saveBest(best);
      }
    }
    if (events & EVENT_FINISH) {
      audio.fanfare();
      resultsTimer = RESULTS_DELAY;
    }
    if ((events & EVENT_SCRAPE) && state.time - lastScrapeSound > 0.3) {
      audio.scrape();
      lastScrapeSound = state.time;
    }
    // Countdown beeps: one per light, a high one for GO.
    if (screen === SCREEN_COUNTDOWN) {
      const second = Math.ceil(state.countdown);
      if (second !== lastCountdownSecond) {
        lastCountdownSecond = second;
        audio.beep(false);
      }
      if (state.countdown <= 0) {
        audio.beep(true);
        screen = SCREEN_RACE;
        announce('Go!');
      }
    }
    if (resultsTimer > 0) {
      resultsTimer -= STEP;
      if (resultsTimer <= 0) {
        screen = SCREEN_RESULTS;
        announce(`Race over. You finished ${state.player.position === 1 ? 'first' : `in position ${state.player.position}`}.`);
      }
    }
  }

  function frame(now) {
    requestAnimationFrame(frame);
    accumulator += Math.min((now - last) / 1000, MAX_FRAME);
    last = now;
    handleActions();
    if (screen === SCREEN_COUNTDOWN || screen === SCREEN_RACE) {
      while (accumulator >= STEP && (screen === SCREEN_COUNTDOWN || screen === SCREEN_RACE)) {
        step();
        accumulator -= STEP;
      }
    } else {
      accumulator = 0;
    }
    renderer.draw(race.state, screen, { selection, best }, STEP);
  }

  // Leaving the tab pauses a running race rather than letting rivals drive off unseen.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && (screen === SCREEN_RACE || screen === SCREEN_COUNTDOWN)) {
      screen = SCREEN_PAUSED;
      announce('Paused.');
    }
  });
  // The first key or click unlocks audio, as browsers require.
  window.addEventListener('keydown', () => audio.unlock(), { once: true });
  window.addEventListener('pointerdown', () => audio.unlock(), { once: true });

  announce('Emberloop GP. Choose a track and a car, then press Space to race.');
  requestAnimationFrame(frame);
}

window.addEventListener('error', (event) => {
  document.title = `ERROR ${event.message}`;
});

if (shot) runShot(shot);
else if (Number.isFinite(autodriveParam) && autodriveParam > 0) runAutodrive(autodriveParam);
else runGame();
