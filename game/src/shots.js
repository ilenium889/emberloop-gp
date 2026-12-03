// The screenshot scenes behind ?shot=start|race|drift|finish. Each one plays the real rules
// forward from a fresh race, steered by the same autopilot that drives the AI, so the frame
// is what a real race looks like and the same seed always gives the same frame.

import { STEP } from './config.js';
import { driveAutopilot } from './ai.js';
import { SCREEN_RACE, SCREEN_RESULTS, SCREEN_TITLE } from './render.js';

/** Seconds of racing the race scene shows. */
const RACE_SECONDS = 13;
/** Seconds of drifting the drift scene shows. */
const DRIFT_SECONDS = 3.5;
/** Longest a finish scene may simulate, seconds. */
const FINISH_LIMIT_SECONDS = 300;

function simulate(race, seconds, playerControls) {
  const steps = Math.round(seconds / STEP);
  for (let index = 0; index < steps; index += 1) {
    const controls = playerControls
      ? playerControls(race.state)
      : driveAutopilot(race.state.player.car, race.state.track);
    race.step(STEP, controls);
  }
}

/** Find the sharpest bend on the circuit, as a progress 0..1. */
function sharpestBend(track) {
  let best = 0;
  let bestBend = 0;
  for (let i = 0; i < track.bend.length; i += 1) {
    if (track.bend[i] > bestBend) {
      bestBend = track.bend[i];
      best = i;
    }
  }
  return best / track.bend.length;
}

/**
 * Set `race` to the named scene (start, race, drift or finish; any other name is start) and
 * return the screen to draw over it and the best lap to show.
 */
export function stageShot(name, race) {
  race.reset();
  const state = race.state;
  if (name !== 'race' && name !== 'drift' && name !== 'finish') {
    // Title: the field on the grid, engines off, the panel over the circuit.
    return { screen: SCREEN_TITLE, best: 0 };
  }
  if (name === 'drift') {
    // Park the player just before the sharpest hairpin at speed, throw it in sideways for a
    // beat, then let the autopilot gather it up and power out — skid marks behind, speed kept.
    const bendAt = sharpestBend(state.track);
    const approach = state.track.pointAt(Math.max(0, bendAt - 0.05));
    const entry = state.player;
    entry.place(approach.x, approach.y, Math.atan2(approach.ty, approach.tx));
    entry.car.vx = approach.tx * 400;
    entry.car.vy = approach.ty * 400;
    // Skid marks start at the car's new rear bumper, not where it sat on the grid.
    entry.lastSkidX = approach.x - approach.tx * 17;
    entry.lastSkidY = approach.y - approach.ty * 17;
    simulate(race, 3 + DRIFT_SECONDS, (raceState) => {
      // The countdown eats the first 3 seconds of steps, so phase on race time, not steps:
      // a half-second flick of the handbrake to kick the tail out, then the autopilot
      // gathers it up and powers out of the hairpin.
      if (raceState.time < 0.5) return { throttle: 0.6, brake: 0, steer: 0.7, handbrake: true };
      return driveAutopilot(raceState.player.car, raceState.track);
    });
    return { screen: SCREEN_RACE, best: state.player.bestLap };
  }
  if (name === 'finish') {
    // A whole race on autopilot, until the player takes the flag.
    const steps = Math.round(FINISH_LIMIT_SECONDS / STEP);
    for (let index = 0; index < steps; index += 1) {
      race.step(STEP, driveAutopilot(state.player.car, state.track));
      if (state.player.finished) break;
    }
    return { screen: SCREEN_RESULTS, best: state.player.bestLap };
  }
  simulate(race, 3 + RACE_SECONDS);
  return { screen: SCREEN_RACE, best: state.player.bestLap };
}
