import { describe, it, expect } from 'vitest';
import { placeByTwoPoints, traceMatrix, traceToWorld, worldToTrace } from './trace';

const REAR = { x: 445, y: 367 };
const FRONT = { x: -810, y: 367 };
/** Where a camera tilted by `deg` would record a world point. */
function shoot(p: { x: number; y: number }, deg: number) {
  const t = (deg * Math.PI) / 180;
  const u = (900 - p.x) / 1.25;
  const v = (1000 - p.y) / 1.25;
  return { x: 40 + u * Math.cos(t) - v * Math.sin(t), y: 60 + u * Math.sin(t) + v * Math.cos(t) };
}

describe('placing a photo from its two axles', () => {
  it.each([0, 2, -7])('recovers every other point exactly when the camera was tilted %d°', (deg) => {
    const t = placeByTwoPoints(shoot(REAR, deg), shoot(FRONT, deg), REAR, FRONT)!;
    for (const p of [{ x: 0, y: 345 }, { x: -27, y: 595 }, { x: 79, y: 607 }]) {
      const w = traceToWorld(t, shoot(p, deg));
      expect(w.x).toBeCloseTo(p.x, 6);
      expect(w.y).toBeCloseTo(p.y, 6);
    }
  });

  it('a 3 px miss on both axles, opposite ways, stays under 10 mm at the rocker', () => {
    const miss = (p: { x: number; y: number }, dy: number) => ({ x: p.x, y: p.y + dy });
    const t = placeByTwoPoints(miss(shoot(REAR, 0), 3), miss(shoot(FRONT, 0), -3), REAR, FRONT)!;
    const w = traceToWorld(t, shoot({ x: -27, y: 595 }, 0));
    expect(Math.hypot(w.x + 27, w.y - 595)).toBeLessThan(10);
  });

  it('converts both ways, and agrees with the matrix the photo is drawn with', () => {
    const t = placeByTwoPoints(shoot(REAR, 3), shoot(FRONT, 3), REAR, FRONT)!;
    const px = { x: 123, y: 456 };
    const back = worldToTrace(t, traceToWorld(t, px));
    expect(back.x).toBeCloseTo(px.x, 6);
    expect(back.y).toBeCloseTo(px.y, 6);
    const toScreen = (w: { x: number; y: number }) => ({ x: 300 - w.x * 0.4, y: 500 - w.y * 0.4 });
    const [a, b, c, d, e, f] = traceMatrix(t, toScreen).match(/-?[\d.]+(?:e-?\d+)?/g)!.map(Number);
    const s = toScreen(traceToWorld(t, px));
    expect(a * px.x + c * px.y + e).toBeCloseTo(s.x, 4);
    expect(b * px.x + d * px.y + f).toBeCloseTo(s.y, 4);
  });

  it('refuses two clicks on the same spot', () => {
    expect(placeByTwoPoints({ x: 5, y: 5 }, { x: 5, y: 5 }, REAR, FRONT)).toBeNull();
  });
});
