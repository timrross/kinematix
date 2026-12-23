/**
 * Derived metrics. Everything here is computed from a solved sweep — the solver
 * is the single source of truth, and these are just post-processing.
 *
 * Each metric has a plain-English one-liner (see EXPLAINERS) surfaced in the UI.
 */

import { DEFAULT_SAG_PERCENT, type Design } from './model';
import type { SweepResult, SweepFrame } from './sweep';
import type { XY } from './solver';
import { antiSquat, antiRise, chainLine, levelGround, type ChassisInputs } from './antisquat';

/** Half-inch chain pitch in mm — the standard bicycle chain pitch. */
const CHAIN_PITCH = 12.7;

export interface LeveragePoint {
  /** Wheel (vertical axle) travel at this step, mm. */
  travel: number;
  /** Shock stroke consumed, mm. */
  shockTravel: number;
  /** Leverage ratio = d(travel)/d(shockTravel). */
  lr: number;
}

export interface AxlePoint {
  /** Horizontal axle displacement from the start; +ve is rearward. */
  rearward: number;
  /** Vertical axle displacement from the start; +ve is up (into travel). */
  vertical: number;
  travel: number;
}

export interface KickbackPoint {
  travel: number;
  /** Crank rotation (degrees) caused by chain growth — pedal kickback. */
  degrees: number;
}

export interface PercentPoint {
  travel: number;
  /** Percentage value, or null where the construction degenerates. */
  percent: number | null;
}

export interface InstantCentrePoint {
  travel: number;
  /** Instant centre of the rear wheel carrier relative to the frame. */
  ic: XY | null;
}

export interface Metrics {
  /** Vertical axle travel at every frame, mm. */
  travel: number[];
  /** Leverage ratio curve, sampled at every frame. */
  leverage: LeveragePoint[];
  /** Total usable rear-wheel travel (max vertical axle displacement), mm. */
  totalTravel: number;
  /**
   * Progressivity %: (initial LR − final LR) / initial LR × 100. Positive means
   * the suspension gets firmer (more progressive) deeper into travel.
   */
  progressivity: number;
  axlePath: AxlePoint[];
  kickback: KickbackPoint[];
  /** Instant centre at every frame (four-bars only; single pivot = the pivot). */
  instantCentre: InstantCentrePoint[];
  /** Anti-squat % across travel. */
  antiSquat: PercentPoint[];
  /** Anti-rise % across travel. */
  antiRise: PercentPoint[];
  /** Frame index of the rider's sag point (30% of travel unless they set it). */
  sagIndex: number;
  /** Anti-squat % at the sag point — the headline single number. */
  antiSquatAtSag: number | null;
  /**
   * The two point ids whose rigid motion defines the instant centre (the axle
   * plus a co-moving carrier point). Used by the UI to draw the construction.
   * Null when the topology has no well-defined wheel carrier.
   */
  carrierRefs: [string, string] | null;
}

/** Central-difference derivative of y w.r.t. x on an irregular-but-monotonic grid. */
export function derivative(x: number[], y: number[]): number[] {
  const n = x.length;
  const d = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    if (i === 0) {
      d[i] = (y[1] - y[0]) / (x[1] - x[0]);
    } else if (i === n - 1) {
      d[i] = (y[n - 1] - y[n - 2]) / (x[n - 1] - x[n - 2]);
    } else {
      d[i] = (y[i + 1] - y[i - 1]) / (x[i + 1] - x[i - 1]);
    }
  }
  return d;
}

function axleAt(frame: SweepFrame, axleId: string): XY {
  return frame.positions[axleId];
}

export function computeMetrics(sweep: SweepResult, design: Design): Metrics {
  // Only use the contiguous converged span starting at full extension; beyond
  // it the geometry is invalid and metrics would be garbage.
  const frames = sweep.frames.slice(0, Math.max(1, sweep.validTo + 1));
  const axle0 = axleAt(frames[0], design.axleId);

  const travel: number[] = [];
  const shockTravel: number[] = [];
  for (const f of frames) {
    const a = axleAt(f, design.axleId);
    travel.push(a.y - axle0.y); // +ve up = into compression
    shockTravel.push(f.shockTravel);
  }

  // Leverage ratio = d(wheel travel)/d(shock stroke), off the solved curve.
  const dTravel = derivative(shockTravel, travel);
  const leverage: LeveragePoint[] = frames.map((_, i) => ({
    travel: travel[i],
    shockTravel: shockTravel[i],
    lr: dTravel[i],
  }));

  const totalTravel = travel[travel.length - 1];
  const lrStart = leverage[0].lr;
  const lrEnd = leverage[leverage.length - 1].lr;
  const progressivity = lrStart !== 0 ? ((lrStart - lrEnd) / lrStart) * 100 : 0;

  const axlePath: AxlePoint[] = frames.map((f, i) => {
    const a = axleAt(f, design.axleId);
    return { rearward: a.x - axle0.x, vertical: a.y - axle0.y, travel: travel[i] };
  });

  const kickback = computeKickback(frames, design, travel);

  // Instant centre, computed kinematically from the actual motion of two points
  // rigidly attached to the wheel carrier (see carrierRefIds / velocityInstantCentre).
  // This is robust to topology — it does not guess which links are "ground links".
  const carrierRefs = carrierRefIds(design);
  const instantCentre: InstantCentrePoint[] = frames.map((_, i) => ({
    travel: travel[i],
    ic: carrierRefs ? velocityInstantCentre(frames, i, carrierRefs[0], carrierRefs[1]) : null,
  }));

  // The front wheel is fixed to the front triangle, so its contact patch x is
  // constant — taken from the home (fully-extended) rear-axle position, NOT the
  // moving per-frame axle.
  const { rearTyreRadius, frontTyreRadius } = design.metrics;
  const frontAxle: XY = { x: axle0.x - design.metrics.wheelbase, y: frontTyreRadius };

  // Anti-squat / anti-rise reuse the per-frame instant centre.
  const antiSquatCurve: PercentPoint[] = [];
  const antiRiseCurve: PercentPoint[] = [];
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    const level = levelGround(f.positions[design.axleId], rearTyreRadius, frontAxle, frontTyreRadius);
    const ic = instantCentre[i].ic;
    const chassis: ChassisInputs = {
      bb: level(f.positions[design.bbId]),
      rearAxle: level(f.positions[design.axleId]),
      ic: ic && level(ic),
      frontContactX: 0,
      cogHeight: design.metrics.cogHeight,
      chainringTeeth: design.metrics.chainringTeeth,
      cogTeeth: design.metrics.cogTeeth,
    };
    antiSquatCurve.push({ travel: travel[i], percent: antiSquat(chassis) });
    antiRiseCurve.push({ travel: travel[i], percent: antiRise(chassis) });
  }

  const sagIndex = sagIndexFor(travel, totalTravel, design.metrics.sagPercent ?? DEFAULT_SAG_PERCENT);
  const antiSquatAtSag = antiSquatCurve[sagIndex]?.percent ?? null;

  return {
    travel,
    leverage,
    totalTravel,
    progressivity,
    axlePath,
    kickback,
    instantCentre,
    antiSquat: antiSquatCurve,
    antiRise: antiRiseCurve,
    sagIndex,
    antiSquatAtSag,
    carrierRefs,
  };
}

/** Index of the frame nearest `percent` of total travel. */
function sagIndexFor(travel: number[], total: number, percent: number): number {
  const target = (percent / 100) * total;
  let best = 0;
  let bestErr = Infinity;
  for (let i = 0; i < travel.length; i++) {
    const err = Math.abs(travel[i] - target);
    if (err < bestErr) {
      bestErr = err;
      best = i;
    }
  }
  return best;
}

/**
 * Pedal kickback: crank rotation forced by the chain as the suspension
 * compresses with the rear wheel not turning. Two things use up chain:
 *
 *  1. the straight upper run gets longer (chain growth), and
 *  2. that run swings round as the axle rises, so it wraps further onto the
 *     sprocket and unwraps from the chainring. The net take-up is
 *     (sprocket radius - chainring radius) x swing angle.
 *
 * The second term is why kickback is worst in the easiest gears; it vanishes
 * only when the two are the same size. Degrees relative to full extension.
 */
function computeKickback(
  frames: SweepFrame[],
  design: Design,
  travel: number[],
): KickbackPoint[] {
  const cogRadius = (design.metrics.cogTeeth * CHAIN_PITCH) / (2 * Math.PI);
  const ringRadius = (design.metrics.chainringTeeth * CHAIN_PITCH) / (2 * Math.PI);

  let run0 = 0;
  let angle0 = 0;
  let last = 0;
  return frames.map((f, i) => {
    const bb = f.positions[design.bbId];
    const line = chainLine(bb, f.positions[design.axleId], ringRadius, cogRadius);
    if (line) {
      const run = Math.hypot(line.q.x - line.p.x, line.q.y - line.p.y);
      const angle = Math.atan2(line.p.y - bb.y, line.p.x - bb.x);
      if (i === 0) { run0 = run; angle0 = angle; }
      const takeUp = run - run0 + (cogRadius - ringRadius) * (angle - angle0);
      last = (takeUp / ringRadius) * (180 / Math.PI);
    }
    return { travel: travel[i], degrees: last };
  });
}

function linkKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

/**
 * Pick two reference points whose rigid motion defines the wheel carrier: the
 * rear axle, plus a *moving* neighbour that is rigidly fixed to it.
 *
 * A neighbour N (directly linked to the axle) is rigidly co-moving with the
 * axle when the axle and N share a third common neighbour M, so that the
 * triangle axle–N–M is rigid (no relative rotation). Picking the axle plus such
 * an N lets us read the carrier's instant centre straight off the solved motion,
 * with no need to guess which links are "ground links" — that guess is exactly
 * what made the old construction fragile when a rocker arm added extra links.
 *
 * Returns null when the axle is not rigidly located (e.g. hangs off a single
 * link), in which case the instant centre is left undefined.
 */
export function carrierRefIds(design: Design): [string, string] | null {
  const axle = design.axleId;
  const fixedIds = new Set(design.points.filter((p) => p.fixed).map((p) => p.id));
  const linkSet = new Set(design.links.map((l) => linkKey(l.a, l.b)));

  const neighbours: string[] = [];
  for (const l of design.links) {
    if (l.a === axle) neighbours.push(l.b);
    else if (l.b === axle) neighbours.push(l.a);
  }

  for (const n of neighbours) {
    if (fixedIds.has(n)) continue; // need a moving point for a velocity
    for (const m of neighbours) {
      if (m === n) continue;
      if (linkSet.has(linkKey(n, m))) return [axle, n]; // triangle axle–n–m is rigid
    }
  }
  return null;
}

/**
 * Instant centre of the wheel carrier relative to the front triangle, read from
 * the actual motion: each carrier point's velocity is perpendicular to the line
 * joining it to the instant centre, so the IC is where the two perpendiculars
 * meet. Velocities come from finite differences between adjacent solved frames.
 *
 * This is the kinematic definition of the instant centre and is identical to the
 * classic four-bar "extend the two links until they cross" construction, but it
 * is robust to any topology (single pivot, four-bar, rocker-driven, etc.).
 * Returns null when the body is momentarily not rotating or the perpendiculars
 * are parallel (instant centre at infinity, e.g. a parallelogram linkage).
 */
export function velocityInstantCentre(
  frames: SweepFrame[],
  i: number,
  refA: string,
  refB: string,
): XY | null {
  // Centered difference where possible (second-order accurate, so the secant
  // direction matches the tangent to O(step²)); one-sided at the ends.
  const lo = i > 0 ? i - 1 : i;
  const hi = i < frames.length - 1 ? i + 1 : i;
  if (lo === hi) return null;
  const a0 = frames[i].positions[refA];
  const b0 = frames[i].positions[refB];
  const va = { x: frames[hi].positions[refA].x - frames[lo].positions[refA].x, y: frames[hi].positions[refA].y - frames[lo].positions[refA].y };
  const vb = { x: frames[hi].positions[refB].x - frames[lo].positions[refB].x, y: frames[hi].positions[refB].y - frames[lo].positions[refB].y };
  if (Math.hypot(va.x, va.y) < 1e-9 || Math.hypot(vb.x, vb.y) < 1e-9) return null;
  // The IC lies along the line through each point perpendicular to its velocity.
  const perpA = { x: a0.x - va.y, y: a0.y + va.x };
  const perpB = { x: b0.x - vb.y, y: b0.y + vb.x };
  return lineIntersection(a0, perpA, b0, perpB);
}

/** Intersection of line p1→p2 and line p3→p4 (infinite lines). Null if parallel. */
export function lineIntersection(p1: XY, p2: XY, p3: XY, p4: XY): XY | null {
  const d = (p1.x - p2.x) * (p3.y - p4.y) - (p1.y - p2.y) * (p3.x - p4.x);
  if (Math.abs(d) < 1e-9) return null;
  const a = p1.x * p2.y - p1.y * p2.x;
  const b = p3.x * p4.y - p3.y * p4.x;
  return {
    x: (a * (p3.x - p4.x) - (p1.x - p2.x) * b) / d,
    y: (a * (p3.y - p4.y) - (p1.y - p2.y) * b) / d,
  };
}

export const EXPLAINERS = {
  leverage:
    'How far the wheel moves for every millimetre the shock moves. At 3.0 the shock carries three times the force the wheel sees, so it needs high pressure and is fussy to damp; at 2.0 it has an easier life and more stroke to work with. Most trail bikes start around 2.5–3.0 fully extended and fall to 2.0–2.5 at bottom-out — that falling shape is what makes the end of the travel feel firm.',
  progressivity:
    'How much firmer the suspension gets deeper into its travel: how far the leverage ratio falls from top to bottom-out. Most modern bikes are 15–30%. Below about 15% you need volume spacers to stop it blowing through on big hits; above about 30% it will happily run a coil, but it can feel harsh and you may never use the last of the travel.',
  axlePath:
    'The route the rear axle takes as the wheel rises, seen from the side. Rearward (to the left here, the same way round as the drawing) means the wheel moves back as it lifts, so it gets out of the way of square-edged hits instead of into them — most bikes move back 5–15 mm before curving forward near bottom-out. A forward path (negative numbers) drives the wheel into the bump and feels harsher, but it grows the chain less, so the pedals stay quieter.',
  antiSquat:
    'How hard the chain and linkage push back when pedalling tries to squat the bike into its travel. 100% is the break-even point: the two cancel and the bike stays level. Below that it sinks under power and bobs; above it the chain pulls against the suspension, which is efficient but tugs the pedals and stiffens the wheel over bumps. Most bikes aim for 90–110% at sag, in the middle of the cassette.',
  antiRise:
    'Under braking, weight shifts forward and the back of the bike wants to rise. Anti-rise is how much the linkage stops it: at 0% the rear extends freely and the bike pitches nose-down into the corner; at 100% it holds ride height, so the geometry stays put, but the brake torque is now propping the suspension up and the wheel tracks the ground less freely. Most trail bikes land at 40–70%.',
  kickback:
    'As the suspension compresses, the straight-line distance from the chainring to the rear cog grows. The chain cannot stretch, so it pulls on the cranks and drags the pedals backwards. This is the total tug from fully extended to bottom-out, in the gear set in Inputs (it is worst in the easiest gears). Under about 10° you will never notice it; past about 20° you feel the pedals kick through fast, rough ground. The same chain growth is what creates anti-squat, so less kickback usually means less pedalling support.',
  sag: 'Sag is how far the bike settles under your weight before you hit anything — about 30% of travel on a typical trail bike. That is where the suspension spends most of its life, so it is the honest place to read anti-squat, anti-rise and leverage.',
  instantCentre:
    'The invisible point the whole rear end momentarily pivots about. Watching it move explains why four-bars behave differently from single pivots — tick "Instant centre" above the drawing to see it.',
  estimate:
    'Anti-squat and anti-rise depend on where the rider and bike carry their weight. Until you set your own numbers, this uses stock estimates for centre-of-gravity height, wheelbase and gearing — change them under Gearing, weight & wheels and the curve moves.',
} as const;
