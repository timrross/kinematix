/**
 * A small, dependency-free SVG line plot, used for every curve.
 *
 * Built for judging change: the "before" curve sits behind as a dashed ghost,
 * the axes land on round numbers, and while a pivot is being dragged they may
 * grow but never shrink or slide, so movement on screen is movement in the bike.
 */

import { useRef } from 'react';

export interface PlotPoint {
  x: number;
  y: number | null;
}

interface Props {
  data: PlotPoint[];
  /** The same curve for the design being compared against. */
  before?: PlotPoint[] | null;
  xLabel: string;
  yLabel: string;
  /** Index of the live travel position. */
  highlightIndex?: number;
  /** Index of the sag point. */
  sagIndex?: number;
  referenceY?: number;
  referenceLabel?: string;
  format?: (y: number) => string;
  color?: string;
  /** Same mm-per-pixel on both axes (for the spatial axle path). */
  equalAspect?: boolean;
  /** Mirror x, so rearward is on the left as it is in the drawing. */
  flipX?: boolean;
  /** Never zoom the y axis in tighter than this: it would dramatise noise. */
  minSpan?: number;
  /** Hold the axes steady (a drag is in progress). */
  frozen?: boolean;
}

const W = 340;
const H = 230;
const PAD = { l: 40, r: 12, t: 16, b: 34 };
const PW = W - PAD.l - PAD.r;
const PH = H - PAD.t - PAD.b;

type Dom = [number, number];

/** 1, 2 or 5 times a power of ten, giving about `target` intervals. */
export function niceStep(span: number, target: number): number {
  const raw = Math.max(span, 1e-9) / target;
  const p = 10 ** Math.floor(Math.log10(raw));
  const k = raw / p;
  return (k <= 1 ? 1 : k <= 2 ? 2 : k <= 5 ? 5 : 10) * p;
}

/** Widen to round numbers and list the ticks between them. */
export function niceAxis([lo, hi]: Dom, target: number): { dom: Dom; ticks: number[]; step: number } {
  const step = niceStep(hi - lo, target);
  const from = Math.floor(lo / step + 1e-9);
  const to = Math.max(from + 1, Math.ceil(hi / step - 1e-9));
  return { dom: [from * step, to * step], step, ticks: Array.from({ length: to - from + 1 }, (_, i) => (from + i) * step) };
}

const union = (a: Dom, b: Dom): Dom => [Math.min(a[0], b[0]), Math.max(a[1], b[1])];
const real = (d: PlotPoint): d is { x: number; y: number } => d.y !== null && Number.isFinite(d.y) && Number.isFinite(d.x);

export default function Plot({
  data, before, xLabel, yLabel, highlightIndex, sagIndex, referenceY, referenceLabel,
  format = (y) => y.toFixed(2), color = 'var(--accent)', equalAspect = false, flipX = false, minSpan = 0, frozen = false,
}: Props) {
  const held = useRef<{ x: Dom; y: Dom } | null>(null);
  const pts = [...data, ...(before ?? [])].filter(real);

  let x: Dom = pts.length ? [Math.min(...pts.map((d) => d.x)), Math.max(...pts.map((d) => d.x))] : [0, 1];
  let y: Dom = pts.length ? [Math.min(...pts.map((d) => d.y)), Math.max(...pts.map((d) => d.y))] : [0, 1];
  if (!equalAspect && x[0] >= 0) x = [0, x[1]];
  if (referenceY !== undefined) y = union(y, [referenceY, referenceY]);
  const short = minSpan - (y[1] - y[0]);
  if (short > 0) y = [y[0] - short / 2, y[1] + short / 2];
  if (frozen && held.current) { x = union(x, held.current.x); y = union(y, held.current.y); }
  held.current = { x, y };

  let ax = niceAxis(x, 5);
  let ay = niceAxis(y, 4);
  if (equalAspect) {
    // One scale for both axes; the spare width is split evenly.
    const s = Math.min(PW / (ax.dom[1] - ax.dom[0]), PH / (ay.dom[1] - ay.dom[0]));
    const mid = (ax.dom[0] + ax.dom[1]) / 2;
    const dom: Dom = [mid - PW / s / 2, mid + PW / s / 2];
    const step = ay.step;
    const ticks: number[] = [];
    for (let t = Math.ceil(dom[0] / step) * step; t <= dom[1]; t += step) ticks.push(t);
    ax = { dom, step, ticks };
    ay = { ...ay, dom: [ay.dom[0], ay.dom[0] + PH / s] };
  }

  const fx = (v: number) => {
    const t = (v - ax.dom[0]) / (ax.dom[1] - ax.dom[0]);
    return PAD.l + (flipX ? 1 - t : t) * PW;
  };
  const fy = (v: number) => PAD.t + (1 - (v - ay.dom[0]) / (ay.dom[1] - ay.dom[0])) * PH;
  // Break the line at gaps rather than bridging them with a made-up segment.
  const path = (list: PlotPoint[]) => {
    let pen = 'M';
    return list.map((d) => {
      if (!real(d)) { pen = 'M'; return ''; }
      const s = `${pen}${fx(d.x).toFixed(1)},${fy(d.y).toFixed(1)}`;
      pen = 'L';
      return s;
    }).join('');
  };
  const label = (v: number, step: number) => v.toFixed(Math.max(0, -Math.floor(Math.log10(step) + 1e-9))).replace(/^-0(\.0+)?$/, '0');

  const at = (i?: number) => {
    const d = i === undefined ? undefined : data[i];
    return d && real(d) ? { x: fx(d.x), y: fy(d.y), v: d.y } : null;
  };
  const live = at(highlightIndex);
  const sag = at(sagIndex);

  return (
    <svg className="plot" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${yLabel} against ${xLabel}${live ? `. Now ${format(live.v)}` : ''}`}>
      {ax.ticks.map((t) => (
        <g key={`x${t}`}>
          <line x1={fx(t)} y1={PAD.t} x2={fx(t)} y2={H - PAD.b} className="plot-grid" />
          <text x={fx(t)} y={H - PAD.b + 13} textAnchor="middle" className="tick">{label(t, ax.step)}</text>
        </g>
      ))}
      {ay.ticks.map((t) => (
        <g key={`y${t}`}>
          <line x1={PAD.l} y1={fy(t)} x2={W - PAD.r} y2={fy(t)} className={t === 0 ? 'axis' : 'plot-grid'} />
          <text x={PAD.l - 6} y={fy(t) + 3.5} textAnchor="end" className="tick">{label(t, ay.step)}</text>
        </g>
      ))}
      {referenceY !== undefined && (
        <>
          <line x1={PAD.l} y1={fy(referenceY)} x2={W - PAD.r} y2={fy(referenceY)} className="axis-ref" />
          {referenceLabel && <text x={PAD.l + 4} y={fy(referenceY) - 4} className="tick ref-label">{referenceLabel}</text>}
        </>
      )}

      {sag && (equalAspect
        ? <><circle cx={sag.x} cy={sag.y} r={4} className="plot-sag-dot" /><text x={sag.x + 8} y={sag.y + 3} className="tick sag-label">sag</text></>
        : <><line x1={sag.x} y1={PAD.t} x2={sag.x} y2={H - PAD.b} className="plot-sag" /><text x={sag.x} y={PAD.t - 5} textAnchor="middle" className="tick sag-label">sag</text></>
      )}

      {before && <path d={path(before)} className="plot-before" />}
      <path d={path(data)} className="plot-line" style={{ stroke: color }} />
      {live && (
        <>
          {!equalAspect && <line x1={live.x} y1={PAD.t} x2={live.x} y2={H - PAD.b} className="plot-cursor" style={{ stroke: color }} />}
          <circle cx={live.x} cy={live.y} r={4.5} className="plot-dot" style={{ fill: color }} />
        </>
      )}
      <text x={PAD.l + PW / 2} y={H - 5} textAnchor="middle" className="axis-label">{xLabel}</text>
    </svg>
  );
}
