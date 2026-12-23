/**
 * One verdict on whether the linkage works, in rider language. The drawing, the
 * Build panel and the banner all read it from here, so they can never disagree.
 */

import type { Design } from './model';
import type { Metrics } from './metrics';
import type { SweepResult } from './sweep';
import { computeMobility } from './topology';

export type HealthKind = 'ok' | 'warn' | 'bad';

export interface Health {
  kind: HealthKind;
  /** Two or three words, for the title strip. */
  label: string;
  title: string;
  /** What to do about it. */
  advice: string;
}

export function designHealth(design: Design, sweep: SweepResult, metrics: Metrics | null): Health {
  const m = computeMobility(design);
  if (m > 0) {
    return {
      kind: 'bad',
      label: "Won't move",
      title: 'Too floppy to move properly',
      advice: `Nothing holds this shape yet. In Build, use Link to add ${m === 1 ? 'one more bar' : `${m} more bars`} between pivots.`,
    };
  }
  if (m < 0) {
    return {
      kind: 'bad',
      label: "Won't move",
      title: 'Locked solid, so it can’t move',
      advice: `There ${m === -1 ? 'is one bar' : `are ${-m} bars`} too many. In Build, delete a bar or let a frame-bolted pivot move.`,
    };
  }
  if (!metrics || sweep.validTo < 1) {
    return {
      kind: 'bad',
      label: "Won't move",
      title: 'Jams straight away',
      advice: 'The bars can’t reach where they need to go. Move the pivots so no two bars line up.',
    };
  }
  // The shock always shortens during the sweep, so the wheel must always rise.
  const wrongWay = metrics.leverage.filter((p) => p.lr <= 0).length;
  if (metrics.totalTravel <= 0 || wrongWay > metrics.leverage.length / 2) {
    return {
      kind: 'bad',
      label: 'Runs backwards',
      title: 'The shock works backwards',
      advice: 'Squashing the shock pushes the wheel down instead of up. Move one end of the shock to the other side of the pivot it swings around.',
    };
  }
  if (wrongWay > 0) {
    return {
      kind: 'warn',
      label: 'Reverses',
      title: 'The wheel changes direction part-way',
      advice: 'The shock keeps squashing but the wheel starts coming back down. Shorten the shock stroke or move a shock mount.',
    };
  }
  if (!sweep.fullyConverged) {
    const pct = Math.round((sweep.validTo / Math.max(1, sweep.frames.length - 1)) * 100);
    return {
      kind: 'warn',
      label: 'Jams part-way',
      title: `Jams after ${pct}% of the shock stroke`,
      advice: 'The numbers stop there too. Shorten the stroke, or move the pivots that line up.',
    };
  }
  return {
    kind: 'ok',
    label: 'It moves',
    title: 'Working through its whole travel',
    advice: 'The linkage moves cleanly from topped out to bottomed out.',
  };
}
