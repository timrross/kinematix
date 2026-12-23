/**
 * Recompute the sweep and metrics whenever the design changes. Kept out of the
 * Zustand store so it only runs when `design` actually changes identity (every
 * edit clones the design, so the memo key is the object reference).
 */

import { useMemo } from 'react';
import type { Design } from '../kinematics/model';
import { solveSweep, type SweepResult } from '../kinematics/sweep';
import { computeMetrics, type Metrics } from '../kinematics/metrics';

export interface Derived {
  sweep: SweepResult;
  metrics: Metrics | null;
}

export function derive(design: Design): Derived {
  const sweep = solveSweep(design);
  const metrics =
    sweep.structurallyValid && sweep.validTo >= 1
      ? computeMetrics(sweep, design)
      : null;
  return { sweep, metrics };
}

export function useDerived(design: Design): Derived {
  return useMemo(() => derive(design), [design]);
}

/** Map a 0..1 animation position to the nearest valid frame index. */
export function frameIndexFor(sweep: SweepResult, t: number): number {
  const last = sweep.validTo >= 0 ? sweep.validTo : sweep.frames.length - 1;
  return Math.round(t * last);
}

/** Do two designs differ in anything that moves a curve? (Names don't.) */
export function sameMechanism(a: Design, b: Design): boolean {
  if (a === b) return true;
  const strip = (d: Design) => JSON.stringify([
    d.points.map((p) => [p.id, p.x, p.y, p.fixed]), d.links.map((l) => [l.a, l.b]),
    d.shock.frame, d.shock.link, d.shock.stroke, d.axleId, d.bbId, { ...d.metrics, known: 0 },
  ]);
  return strip(a) === strip(b);
}
