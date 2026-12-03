// The AI drivers: each one chases a point ahead on the centreline, brakes for the bend it
// can see coming, and keeps its own line through the corner. Skill sets how close to the
// car's limit it dares run; the rubber band keeps the field close for a whole race.

/** How far ahead, in pixels, a driver aims at, scaled by speed. */
const LOOKAHEAD_MIN = 90;
const LOOKAHEAD_PER_SPEED = 0.55;

/** A bend this sharp (radians per pixel) is a hairpin: brake hard for it. */
const HAIRPIN_BEND = 0.0045;

function angleDiff(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/**
 * One step of driving. `car` is the physics car, `track` the circuit, `skill` 0..1, and
 * `rubberBand` a speed multiplier (above 1 when the driver is chasing, below when leading).
 * Returns { throttle, brake, steer, handbrake } for car.step.
 */
export function driveAI(car, track, skill, rubberBand) {
  const tuning = car.tuning;
  const loc = track.locate(car.x, car.y);
  const speed = Math.abs(car.speed);
  const lookahead = LOOKAHEAD_MIN + speed * LOOKAHEAD_PER_SPEED;
  const ahead = track.pointAt(loc.progress + lookahead / track.total);
  const steerAngle = Math.atan2(ahead.y - car.y, ahead.x - car.x);
  const steerError = angleDiff(steerAngle, car.angle);
  const steer = Math.max(-1, Math.min(1, steerError * 2.2));

  // The bend ahead decides the speed: full throttle on a straight, lift and brake into a
  // hairpin, and never quite the car's limit unless the driver is a sharp one.
  const bend = track.bendAhead(loc.progress, lookahead + 160);
  let targetSpeed = tuning.topSpeed * (0.72 + 0.26 * skill);
  if (bend > HAIRPIN_BEND) targetSpeed = Math.min(targetSpeed, 210 + 160 * skill);
  else if (bend > 0.0022) targetSpeed = Math.min(targetSpeed, 330 + 110 * skill);
  targetSpeed *= rubberBand;

  // A car that has run wide aims back at the road instead of the racing line.
  const wide = Math.abs(loc.lateral) > track.halfWidth * 0.8;
  let throttle = 0;
  let brake = 0;
  if (speed < targetSpeed) throttle = wide ? 0.55 : 1;
  else if (speed > targetSpeed + 25) brake = 0.9;
  else throttle = 0.35;

  // Drift the tightest corners: it looks fast and keeps the nose pointed at the exit.
  const handbrake = bend > HAIRPIN_BEND && speed > 260 && Math.abs(steerError) > 0.5;
  return { throttle, brake, steer, handbrake };
}

/** The autopilot that stages screenshots and self-tests: the same driver, at full skill. */
export function driveAutopilot(car, track) {
  return driveAI(car, track, 0.96, 1);
}
