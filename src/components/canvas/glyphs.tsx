/** The marks the drawing is made of. Pure SVG, all in screen pixels. */

import type { XY } from '../../kinematics/solver';

/**
 * Flat-top hexagon: the "bolt head". Frame-fixed pivots are hexagons and moving
 * pivots circles, so the two stay distinguishable without relying on colour.
 */
export function hexPath(cx: number, cy: number, r: number): string {
  let d = '';
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 3) * i;
    d += `${i === 0 ? 'M' : 'L'}${(cx + r * Math.cos(a)).toFixed(2)},${(cy + r * Math.sin(a)).toFixed(2)}`;
  }
  return `${d} Z`;
}

export function PivotMark({ at, fixed, className, r = 7 }: { at: XY; fixed: boolean; className: string; r?: number }) {
  return fixed
    ? <path d={hexPath(at.x, at.y, r + 1)} className={className} />
    : <circle cx={at.x} cy={at.y} r={r} className={className} />;
}

/**
 * The marker used over a photo. Hollow, with a crosshair that stops short of the
 * centre, so the bolt being lined up stays visible inside it.
 */
export function SightMark({ at, fixed, className, r = 9 }: { at: XY; fixed: boolean; className: string; r?: number }) {
  const arm = r + 6;
  const gap = 3;
  const d = `M${at.x - arm},${at.y}H${at.x - gap}M${at.x + gap},${at.y}H${at.x + arm}`
    + `M${at.x},${at.y - arm}V${at.y - gap}M${at.x},${at.y + gap}V${at.y + arm}`;
  const ring = fixed ? hexPath(at.x, at.y, r + 1) : `M${at.x + r},${at.y}a${r},${r} 0 1 0 ${-2 * r},0a${r},${r} 0 1 0 ${2 * r},0Z`;
  return (
    <g className={`sight ${className}`}>
      <path d={ring + d} className="sight-halo" />
      <path d={ring + d} className="sight-line" />
    </g>
  );
}

export function Shock({ a, b, valid, faint }: { a: XY; b: XY; valid: boolean; faint?: boolean }) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const coils = 6;
  const from = 0.28;
  const to = 0.72;
  const amp = 7;
  const pts: string[] = [];
  for (let i = 0; i <= coils; i++) {
    const t = from + (i / coils) * (to - from);
    const side = i % 2 === 0 ? 1 : -1;
    pts.push(`${(a.x + ux * len * t - uy * amp * side).toFixed(1)},${(a.y + uy * len * t + ux * amp * side).toFixed(1)}`);
  }
  return (
    <g className={`shock ${valid ? '' : 'shock-invalid'} ${faint ? 'faint' : ''}`}>
      <line x1={a.x} y1={a.y} x2={a.x + dx * from} y2={a.y + dy * from} className="shock-rod" />
      <polyline points={pts.join(' ')} className="shock-coil" />
      <line x1={a.x + dx * to} y1={a.y + dy * to} x2={b.x} y2={b.y} className="shock-rod" />
    </g>
  );
}

/** Drafting-style dimension line showing live wheel travel, beside the axle. */
export function TravelDimension({ home, now, worldTravel }: { home: XY; now: XY; worldTravel: number }) {
  if (Math.abs(worldTravel) < 2) return null;
  const x = Math.min(home.x, now.x) - 26;
  const top = Math.min(home.y, now.y);
  const bot = Math.max(home.y, now.y);
  return (
    <g>
      <line x1={home.x} y1={home.y} x2={x - 5} y2={home.y} className="dim-tick" />
      <line x1={now.x} y1={now.y} x2={x - 5} y2={now.y} className="dim-tick" />
      <line x1={x} y1={top} x2={x} y2={bot} className="dim-line" />
      <path d={`M${x - 4},${top + 7}L${x},${top}L${x + 4},${top + 7}M${x - 4},${bot - 7}L${x},${bot}L${x + 4},${bot - 7}`} fill="none" className="dim-line" />
      <text x={x - 8} y={(top + bot) / 2 + 4} textAnchor="end" className="dim-label">{Math.abs(worldTravel).toFixed(0)} mm</text>
    </g>
  );
}

/** Andrew's monotone-chain convex hull, for the front-triangle silhouette. */
export function convexHull(pts: XY[]): XY[] {
  const p = [...pts].sort((a, b) => a.x - b.x || a.y - b.y);
  if (p.length < 3) return p;
  const cross = (o: XY, a: XY, b: XY) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const half = (list: XY[]) => {
    const out: XY[] = [];
    for (const pt of list) {
      while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], pt) <= 0) out.pop();
      out.push(pt);
    }
    out.pop();
    return out;
  };
  return half(p).concat(half(p.reverse()));
}
