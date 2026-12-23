/**
 * Where a bike photo sits in the world. The photo is placed by a similarity
 * (scale + rotation + shift), solved from the two wheel axles.
 *
 * Why the axles: they are the longest known distance on the bike and both are
 * sharp points, so a click that misses by a few pixels is spread over the whole
 * wheelbase. Two points also fix the tilt, which a single wheel can't.
 *
 * World x runs rearward while a drive-side photo has the rear wheel on the left,
 * so x is mirrored: pixel columns run towards -x and pixel rows towards -y.
 */

import type { XY } from '../kinematics/solver';

export interface TracePlacement {
  /** mm per image pixel. */
  scale: number;
  /** Radians, anticlockwise in world space. */
  rotation: number;
  /** World position of the photo's top-left pixel. */
  originX: number;
  originY: number;
}

export function traceToWorld(t: TracePlacement, px: XY): XY {
  const c = Math.cos(t.rotation) * t.scale;
  const s = Math.sin(t.rotation) * t.scale;
  return { x: t.originX - px.x * c + px.y * s, y: t.originY - px.x * s - px.y * c };
}

export function worldToTrace(t: TracePlacement, w: XY): XY {
  const dx = w.x - t.originX;
  const dy = w.y - t.originY;
  const c = Math.cos(t.rotation) / t.scale;
  const s = Math.sin(t.rotation) / t.scale;
  return { x: -dx * c - dy * s, y: dx * s - dy * c };
}

/** Two axles closer than this (in photo pixels) can't be a real bike. */
const MIN_SPAN_PX = 20;

/** Place the photo so two of its pixels land on two known world points. */
export function placeByTwoPoints(pxA: XY, pxB: XY, worldA: XY, worldB: XY): TracePlacement | null {
  // Mirror pixels into the world's handedness, then it is a plain similarity.
  const ax = pxB.x - pxA.x;
  const ay = pxB.y - pxA.y;
  const span = Math.hypot(ax, ay);
  const wx = worldB.x - worldA.x;
  const wy = worldB.y - worldA.y;
  const wspan = Math.hypot(wx, wy);
  if (span < MIN_SPAN_PX || wspan < 1) return null;
  let rotation = Math.atan2(wy, wx) - Math.atan2(-ay, -ax);
  rotation = Math.atan2(Math.sin(rotation), Math.cos(rotation));
  const scale = wspan / span;
  const at0 = traceToWorld({ scale, rotation, originX: 0, originY: 0 }, pxA);
  return { scale, rotation, originX: worldA.x - at0.x, originY: worldA.y - at0.y };
}

/** SVG matrix that draws the photo (in its own pixels) into the view. */
export function traceMatrix(t: TracePlacement, toScreen: (w: XY) => XY): string {
  const o = toScreen(traceToWorld(t, { x: 0, y: 0 }));
  const u = toScreen(traceToWorld(t, { x: 1, y: 0 }));
  const v = toScreen(traceToWorld(t, { x: 0, y: 1 }));
  return `matrix(${u.x - o.x} ${u.y - o.y} ${v.x - o.x} ${v.y - o.y} ${o.x} ${o.y})`;
}
