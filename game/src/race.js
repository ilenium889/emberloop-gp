// The race itself: the field of cars, the laps, the positions, the clock. It owns no drawing
// and no input: step() takes the player's controls, advances every car one fixed step, and
// returns what happened as bit flags, so the caller can react without the race knowing about
// screens or sound.

import { CARS, FIELD_SIZE, RACE_LAPS, RIVALS } from './config.js';
import { CAR_HALF_LENGTH } from './car.js';
import { buildTrack } from './track.js';
import { createCar } from './car.js';
import { driveAI } from './ai.js';

export const EVENT_LAP = 1;
export const EVENT_FINISH = 2;
export const EVENT_SCRAPE = 4;
export const EVENT_OFFTRACK = 8;

/** Countdown length, seconds, and the go! moment. */
export const COUNTDOWN_SECONDS = 3;

/** A checkpoint the car must pass before a start-line crossing counts as a lap. */
const CHECKPOINT_LOW = 0.35;
const CHECKPOINT_HIGH = 0.65;

/** Skid-mark segments kept per car, oldest dropped. */
const MAX_SKIDS = 220;

function wrapProgress(p) {
  return ((p % 1) + 1) % 1;
}

export function createRace(trackDefinition, carIndex, random) {
  const track = buildTrack(trackDefinition);
  const cars = [];
  const playerTuning = CARS[carIndex];

  // The grid: staggered two abreast behind the line, player at the back of the front row.
  function gridSpot(slot) {
    const row = Math.floor(slot / 2);
    const side = slot % 2 === 0 ? -1 : 1;
    const back = 0.012 + row * 0.014;
    const p = track.pointAt(wrapProgress(1 - back));
    const lateral = side * 26;
    return {
      x: p.x + -p.ty * lateral,
      y: p.y + p.tx * lateral,
      angle: Math.atan2(p.ty, p.tx),
    };
  }

  let rivalIndex = 0;
  for (let slot = 0; slot < FIELD_SIZE; slot += 1) {
    const isPlayer = slot === 1;
    let tuning;
    let name;
    let color;
    let dark;
    let skill = 1;
    if (isPlayer) {
      tuning = playerTuning;
      name = 'YOU';
      color = playerTuning.color;
      dark = playerTuning.dark;
    } else {
      const rival = RIVALS[rivalIndex];
      rivalIndex += 1;
      // Rivals share the three car tunes in turn (their colours and skills still differ),
      // so each one drives a familiar-feeling car with its own aggression.
      tuning = CARS[(slot * 2 + 1) % CARS.length];
      name = rival.name;
      color = rival.color;
      dark = rival.dark;
      skill = rival.skill;
    }
    const spot = gridSpot(slot);
    const { car, step, place } = createCar(tuning, spot.x, spot.y, spot.angle);
    cars.push({
      car,
      step,
      place,
      isPlayer,
      name,
      color,
      dark,
      skill,
      progress: 0,
      lastProgress: 0,
      /** Continuous distance around the loop, laps included: positions sort by this. */
      distance: 0,
      lap: 1,
      totalProgress: 0,
      passedCheckpoint: false,
      finished: false,
      finishTime: 0,
      lapTimes: [],
      lapStart: 0,
      bestLap: 0,
      position: slot + 1,
      skids: [],
      lastSkidX: 0,
      lastSkidY: 0,
    });
  }

  const state = {
    track,
    cars,
    time: 0,
    countdown: COUNTDOWN_SECONDS,
    running: false,
    finished: false,
    player: cars.find((c) => c.isPlayer),
    message: '',
    messageTimer: 0,
  };

  function reset() {
    for (let slot = 0; slot < cars.length; slot += 1) {
      const entry = cars[slot];
      const spot = gridSpot(slot);
      entry.place(spot.x, spot.y, spot.angle);
      // The grid sits just behind the line: seed progress and distance from the grid spot,
      // so the front row really starts ahead and the line wrap never drops a car a lap.
      entry.progress = track.locate(spot.x, spot.y).progress;
      entry.lastProgress = entry.progress;
      entry.distance = entry.progress;
      // Skid marks start at the car's rear bumper, not wherever it last drifted.
      entry.lastSkidX = spot.x - Math.cos(spot.angle) * CAR_HALF_LENGTH;
      entry.lastSkidY = spot.y - Math.sin(spot.angle) * CAR_HALF_LENGTH;
      entry.lap = 1;
      entry.totalProgress = 0;
      entry.passedCheckpoint = false;
      entry.finished = false;
      entry.finishTime = 0;
      entry.lapTimes = [];
      entry.lapStart = 0;
      entry.bestLap = 0;
      entry.position = slot + 1;
      entry.skids = [];
    }
    state.time = 0;
    state.countdown = COUNTDOWN_SECONDS;
    state.running = false;
    state.finished = false;
    state.message = '';
    state.messageTimer = 0;
  }

  function crossLine(entry) {
    // A lap counts only after the car passed the middle of the circuit.
    if (!entry.passedCheckpoint) return 0;
    entry.passedCheckpoint = false;
    const lapTime = state.time - entry.lapStart;
    entry.lapTimes.push(lapTime);
    if (entry.bestLap === 0 || lapTime < entry.bestLap) entry.bestLap = lapTime;
    entry.lapStart = state.time;
    entry.lap += 1;
    if (entry.lap > RACE_LAPS) {
      entry.finished = true;
      entry.finishTime = state.time;
      return EVENT_FINISH;
    }
    return EVENT_LAP;
  }

  function updatePositions() {
    const order = [...cars].sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.totalProgress - a.totalProgress;
    });
    order.forEach((entry, index) => {
      entry.position = index + 1;
    });
  }

  function leaveSkid(entry) {
    const c = entry.car;
    if (c.drifting && Math.abs(c.speed) > 120) {
      const rearX = c.x - Math.cos(c.angle) * CAR_HALF_LENGTH;
      const rearY = c.y - Math.sin(c.angle) * CAR_HALF_LENGTH;
      if (Math.hypot(rearX - entry.lastSkidX, rearY - entry.lastSkidY) > 6) {
        entry.skids.push({ x1: entry.lastSkidX, y1: entry.lastSkidY, x2: rearX, y2: rearY, life: 1 });
        if (entry.skids.length > MAX_SKIDS) entry.skids.shift();
        entry.lastSkidX = rearX;
        entry.lastSkidY = rearY;
      }
    } else {
      entry.lastSkidX = c.x - Math.cos(c.angle) * CAR_HALF_LENGTH;
      entry.lastSkidY = c.y - Math.sin(c.angle) * CAR_HALF_LENGTH;
    }
    for (const skid of entry.skids) skid.life -= 0.0012;
    while (entry.skids.length > 0 && entry.skids[0].life <= 0) entry.skids.shift();
  }

  function bumpCars() {
    for (let i = 0; i < cars.length; i += 1) {
      for (let j = i + 1; j < cars.length; j += 1) {
        const a = cars[i].car;
        const b = cars[j].car;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy);
        const min = CAR_HALF_LENGTH * 1.5;
        if (dist > 0 && dist < min) {
          const push = (min - dist) / 2;
          const nx = dx / dist;
          const ny = dy / dist;
          a.x -= nx * push;
          a.y -= ny * push;
          b.x += nx * push;
          b.y += ny * push;
          const swap = (a.vx * nx + a.vy * ny - (b.vx * nx + b.vy * ny)) * 0.4;
          a.vx -= nx * swap;
          a.vy -= ny * swap;
          b.vx += nx * swap;
          b.vy += ny * swap;
        }
      }
    }
  }

  /**
   * One fixed step. `controls` is { throttle, brake, steer, handbrake } for the player.
   * Before the lights go out the cars hold still; after the last car finishes the race
   * keeps rolling so the results screen has a live backdrop.
   */
  function step(dt, controls) {
    let events = 0;
    if (state.countdown > 0) {
      state.countdown -= dt;
      if (state.countdown <= 0) {
        state.running = true;
        state.message = 'GO!';
        state.messageTimer = 1.2;
      }
      return events;
    }
    state.time += dt;
    if (state.messageTimer > 0) state.messageTimer -= dt;

    const playerTotal = state.player.totalProgress;
    for (const entry of cars) {
      if (entry.finished) continue;
      let input;
      if (entry.isPlayer) input = controls;
      else {
        // Rubber band: a rival a good way behind the player gets a nudge, one a good way
        // ahead is reined in, so the field stays close for a whole race — but the band is
        // wide, so the cars still spread out and race each other instead of queueing up.
        const gap = entry.totalProgress - playerTotal;
        const rubberBand = gap < -0.08 ? 1.04 : gap > 0.12 ? 0.97 : 1;
        input = driveAI(entry.car, track, entry.skill, rubberBand);
      }
      entry.step(dt, input.throttle, input.brake, input.steer, input.handbrake, track);
      const loc = track.locate(entry.car.x, entry.car.y);
      entry.lastProgress = entry.progress;
      entry.progress = loc.progress;
      // Continuous distance: the wrap at the start line must not drop a car a lap behind.
      let delta = entry.progress - entry.lastProgress;
      if (delta < -0.5) delta += 1;
      else if (delta > 0.5) delta -= 1;
      entry.distance += delta;
      if (entry.progress > CHECKPOINT_LOW && entry.progress < CHECKPOINT_HIGH) entry.passedCheckpoint = true;
      if (entry.lastProgress > 0.9 && entry.progress < 0.1) {
        const crossed = crossLine(entry);
        events |= crossed;
        if (entry.isPlayer) {
          if (crossed & EVENT_FINISH) {
            state.finished = true;
            state.message = 'FINISH!';
            state.messageTimer = 2.5;
          } else if (entry.lap === RACE_LAPS) {
            state.message = 'FINAL LAP';
            state.messageTimer = 2;
          } else {
            state.message = `LAP ${entry.lap}`;
            state.messageTimer = 1.6;
          }
        }
      }
      entry.totalProgress = entry.distance;
      if (entry.car.scraping && entry.isPlayer) events |= EVENT_SCRAPE;
      if (entry.car.offTrack && entry.isPlayer) events |= EVENT_OFFTRACK;
      leaveSkid(entry);
    }
    bumpCars();
    updatePositions();
    if (cars.every((c) => c.finished)) state.finished = true;
    return events;
  }

  reset();
  return { state, reset, step };
}
