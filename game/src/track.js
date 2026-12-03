// The circuit: a closed Catmull-Rom spline through the track's control points, sampled into
// a polyline with arc-length lookup. Everything a car needs to know about where the road is —
// the point at a progress, the tangent there, how far a point is from the centreline, how sharp
// the bend ahead is — comes from this one module, and nothing here draws or steps a car.

import { TRACK_HALF_WIDTH } from './config.js';

/** Samples per spline segment: 400+ points around the loop is plenty for smooth steering. */
const SAMPLES_PER_SEGMENT = 32;

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return [
    0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

/**
 * Build a circuit from a TRACKS entry. Returns the sampled centreline (points, tangents and
 * cumulative lengths), the loop's total length, and the lookups below. Progress is 0..1 around
 * the loop; the start/finish line sits at progress 0.
 */
export function buildTrack(definition) {
  const control = definition.points;
  const count = control.length;
  const points = [];
  for (let i = 0; i < count; i += 1) {
    const p0 = control[(i - 1 + count) % count];
    const p1 = control[i];
    const p2 = control[(i + 1) % count];
    const p3 = control[(i + 2) % count];
    for (let s = 0; s < SAMPLES_PER_SEGMENT; s += 1) {
      points.push(catmullRom(p0, p1, p2, p3, s / SAMPLES_PER_SEGMENT));
    }
  }
  const n = points.length;
  const lengths = new Array(n + 1).fill(0);
  for (let i = 0; i < n; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % n];
    lengths[i + 1] = lengths[i] + Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  const total = lengths[n];
  // Tangents and a bend measure (radians of turn per pixel) at each sample.
  const tangents = new Array(n);
  const bend = new Array(n);
  for (let i = 0; i < n; i += 1) {
    const a = points[(i - 1 + n) % n];
    const b = points[(i + 1) % n];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy) || 1;
    tangents[i] = [dx / len, dy / len];
  }
  for (let i = 0; i < n; i += 1) {
    const a = tangents[(i - 2 + n) % n];
    const b = tangents[(i + 2) % n];
    const cross = a[0] * b[1] - a[1] * b[0];
    const dot = Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1]));
    bend[i] = Math.abs(Math.atan2(cross, dot)) / (lengths[Math.min(i + 2, n)] - lengths[Math.max(i - 2, 0)] || 1);
  }

  function sampleAt(distance) {
    let d = ((distance % total) + total) % total;
    let lo = 0;
    let hi = n;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (lengths[mid] <= d) lo = mid + 1;
      else hi = mid;
    }
    const i = Math.max(0, lo - 1);
    const seg = lengths[i + 1] - lengths[i] || 1;
    const t = (d - lengths[i]) / seg;
    const a = points[i];
    const b = points[(i + 1) % n];
    return { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, index: i };
  }

  return {
    definition,
    points,
    tangents,
    bend,
    total,
    halfWidth: TRACK_HALF_WIDTH,
    /** Centreline point and tangent at a progress 0..1. */
    pointAt(progress) {
      const s = sampleAt(progress * total);
      const tan = tangents[s.index];
      return { x: s.x, y: s.y, tx: tan[0], ty: tan[1] };
    },
    /** Sharpest bend (radians per pixel) within `ahead` pixels past a progress. */
    bendAhead(progress, ahead) {
      const start = Math.floor(progress * n);
      const steps = Math.max(1, Math.round((ahead / total) * n));
      let worst = 0;
      for (let k = 0; k <= steps; k += 1) worst = Math.max(worst, bend[(start + k) % n]);
      return worst;
    },
    /**
     * Where a point sits relative to the road: its progress around the loop and its signed
     * lateral offset from the centreline (positive is left of the direction of travel).
     * Coarse scan then a local refine, so it stays cheap at 60 steps a second.
     */
    locate(x, y) {
      let best = -1;
      let bestDist = Infinity;
      const stride = 4;
      for (let i = 0; i < n; i += stride) {
        const dx = points[i][0] - x;
        const dy = points[i][1] - y;
        const d = dx * dx + dy * dy;
        if (d < bestDist) {
          bestDist = d;
          best = i;
        }
      }
      for (let k = -stride; k <= stride; k += 1) {
        const i = (best + k + n) % n;
        const dx = points[i][0] - x;
        const dy = points[i][1] - y;
        const d = dx * dx + dy * dy;
        if (d < bestDist) {
          bestDist = d;
          best = i;
        }
      }
      const p = points[best];
      const tan = tangents[best];
      // Signed lateral offset: cross product of tangent and (point - centreline).
      const lateral = (x - p[0]) * -tan[1] + (y - p[1]) * tan[0];
      return { progress: lengths[best] / total, lateral, distance: Math.sqrt(bestDist) };
    },
  };
}
