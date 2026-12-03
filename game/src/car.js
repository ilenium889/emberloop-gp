// One car's physics: a point with a heading and a velocity, driven like an arcade car.
// Engine force along the nose, steering that bites harder the faster you go (up to a point),
// grip that bleeds off sideways slide, a handbrake that lets the tail out, and the wall at the
// edge of the road. Nothing here knows about laps, positions or other cars.

import { RUNOFF, TRACK_HALF_WIDTH } from './config.js';

/** Car body half-length / half-width, for collisions and the wall. */
export const CAR_HALF_LENGTH = 17;
export const CAR_HALF_WIDTH = 9;

function clamp(value, low, high) {
  return Math.max(low, Math.min(high, value));
}

export function createCar(tuning, x, y, angle) {
  const car = {
    tuning,
    x,
    y,
    angle,
    /** Velocity, pixels per second, in world space. */
    vx: 0,
    vy: 0,
    /** -1..1 steering, and whether the tail is out right now. */
    steer: 0,
    drifting: false,
    /** Speed along the nose, pixels per second. */
    speed: 0,
    /** True while any tyre is off the asphalt. */
    offTrack: false,
    /** True while scraping the wall this step. */
    scraping: false,
  };

  /**
   * One fixed step. `throttle` is 0..1, `brake` 0..1, `steer` -1..1, `handbrake` a boolean.
   * `track` is the circuit (for the wall); pass null and the car runs free.
   */
  function step(dt, throttle, brake, steer, handbrake, track) {
    const fx = Math.cos(car.angle);
    const fy = Math.sin(car.angle);
    // Forward and sideways speed, relative to where the nose points.
    let forward = car.vx * fx + car.vy * fy;
    let lateral = car.vx * -fy + car.vy * fx;

    // The engine pulls along the nose; the brake pulls the other way. Rolling drag grows
    // with speed, and grass drags far harder than asphalt.
    const engine = throttle * tuning.accel;
    forward += engine * dt;
    if (brake > 0) {
      const decel = tuning.brake * brake;
      forward -= Math.sign(forward) * Math.min(Math.abs(forward), decel * dt);
    }
    const drag = car.offTrack ? 1.6 : 0.35;
    forward -= forward * drag * dt * 0.5;
    if (forward > tuning.topSpeed) forward = tuning.topSpeed;
    if (forward < -tuning.topSpeed * 0.35) forward = -tuning.topSpeed * 0.35;

    // Steering: the nose turns in proportion to steer and speed, less at very high speed.
    const speedFactor = clamp(Math.abs(forward) / 220, 0, 1) * (1 - clamp(Math.abs(forward) / 1400, 0, 0.45));
    const turn = steer * tuning.steer * speedFactor * (forward >= 0 ? 1 : -1);
    car.angle += turn * dt;
    car.steer = steer;

    // Grip: sideways slide is damped hard on asphalt, weakly while drifting, so the tail
    // steps out and the car slides. The handbrake cuts grip and locks the rear wheels.
    car.drifting = handbrake || (Math.abs(steer) > 0.85 && Math.abs(forward) > 300 && Math.abs(lateral) > 40);
    const grip = car.drifting ? 2.2 : tuning.grip;
    lateral -= lateral * Math.min(1, grip * dt);

    const nfx = Math.cos(car.angle);
    const nfy = Math.sin(car.angle);
    car.vx = nfx * forward + -nfy * lateral;
    car.vy = nfy * forward + nfx * lateral;
    car.x += car.vx * dt;
    car.y += car.vy * dt;
    car.speed = forward;
    car.scraping = false;
    car.offTrack = false;

    if (track) {
      const loc = track.locate(car.x, car.y);
      car.offTrack = Math.abs(loc.lateral) > TRACK_HALF_WIDTH;
      const limit = TRACK_HALF_WIDTH + RUNOFF - CAR_HALF_WIDTH;
      if (Math.abs(loc.lateral) > limit) {
        // The wall: shove the car back onto the road and kill the outward velocity.
        const over = Math.abs(loc.lateral) - limit;
        const sign = Math.sign(loc.lateral);
        const pt = track.pointAt(loc.progress);
        // Left normal of travel is (-ty, tx); push back along it.
        car.x -= -pt.ty * sign * over;
        car.y -= pt.tx * sign * over;
        const outward = car.vx * -pt.ty * sign + car.vy * pt.tx * sign;
        if (outward > 0) {
          car.vx -= -pt.ty * sign * outward;
          car.vy -= pt.tx * sign * outward;
        }
        car.speed *= 0.82;
        car.scraping = true;
      }
    }
    return car;
  }

  function place(x, y, angle) {
    car.x = x;
    car.y = y;
    car.angle = angle;
    car.vx = 0;
    car.vy = 0;
    car.speed = 0;
  }

  return { car, step, place };
}
