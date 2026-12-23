/** Plain-language notes on what a pivot is and what moving it does. */

import type { Design, Point } from '../kinematics/model';

/**
 * Keyed off the jobs the design actually assigns (axle / bottom bracket / shock
 * ends), so it stays right for hand-built and traced designs, not just presets.
 */
export function pivotBlurb(d: Design, p: Point): string {
  if (p.id === d.axleId) return 'The rear axle. It slides along the ground here, so moving it changes the chainstay and wheelbase. Height is set by the wheel size.';
  if (p.id === d.bbId) return 'Where the cranks turn. The chain pulls from here, so this height drives anti-squat.';
  if (p.id === d.shock.frame) return "The shock's frame end. Move it to change the leverage curve: how progressive the bike feels.";
  if (p.id === d.shock.link) return "The shock's moving end. Tiny moves here swing the leverage curve a long way.";
  if (/main pivot/i.test(p.name)) return 'The swingarm hinge on the frame. Raising it adds anti-squat and pedal kickback.';
  if (/rocker/i.test(p.name)) return 'Part of the rocker. It sets how fast the shock compresses as the wheel rises.';
  if (p.fixed) return 'Bolted to the front triangle. Moving it re-aims the whole axle path.';
  return 'Rides on the linkage. Moving it reshapes the axle path and the leverage curve.';
}

/** Where to look for a pivot on a real bike, for the guided trace. */
export function whereToLook(d: Design, p: Point): string {
  if (p.id === d.bbId) return 'The centre of the crank axle.';
  if (p.id === d.shock.frame) return 'The bolt holding the shock to the frame.';
  if (p.id === d.shock.link) return 'The bolt at the shock’s other end, on the part that moves.';
  if (/main pivot/i.test(p.name)) return 'The big bearing just above or behind the cranks, where the swingarm hinges.';
  if (/horst/i.test(p.name)) return 'The small bolt just in front of and below the rear axle, on the chainstay.';
  if (/rocker pivot/i.test(p.name)) return 'The bearing where the rocker link hinges on the frame.';
  if (/seatstay/i.test(p.name)) return 'The bolt where the seatstay meets the rocker link.';
  if (/lower link end/i.test(p.name)) return 'The swingarm end of the lower short link.';
  if (/upper link end/i.test(p.name)) return 'The swingarm end of the upper short link.';
  if (/lower link/i.test(p.name)) return 'The frame end of the lower short link, near the cranks.';
  if (/upper link/i.test(p.name)) return 'The frame end of the upper short link.';
  return p.fixed ? 'A bolt on the frame that never moves.' : 'A bolt on the moving part of the rear end.';
}
