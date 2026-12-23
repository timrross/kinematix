/**
 * The magnifier. Shows what is under the aim point, enlarged, off to one side so
 * neither the cursor nor a fingertip covers it. Everything inside is drawn by the
 * same transforms as the main view, so what lines up here lines up there.
 */

import { useId } from 'react';
import type { XY } from '../../kinematics/solver';
import type { Design } from '../../kinematics/model';
import type { TraceImage } from '../../state/store';
import { traceMatrix } from '../../geometry/trace';
import { worldToScreen, type Transform } from '../../geometry/transform';
import { SightMark } from './glyphs';

/** Centre of the loupe: clear of the aim point, and always fully on screen. */
export function placeLoupe(aim: XY, w: number, h: number, r: number, touch: boolean): XY {
  const pad = r + 6;
  const clear = r + (touch ? 52 : 34);
  const clampX = (x: number) => Math.min(w - pad, Math.max(pad, x));
  const clampY = (y: number) => Math.min(h - pad, Math.max(pad, y));
  // Preferred: straight above (a finger comes from below), else to a side.
  if (aim.y - clear >= pad) return { x: clampX(aim.x), y: aim.y - clear };
  const side = aim.x + clear <= w - pad ? 1 : -1;
  return { x: clampX(aim.x + side * clear), y: clampY(aim.y) };
}

export default function Loupe({ aim, aimScreen, transform, trace, design, shown, activeId, w, h, touch }: {
  /** World point being aimed at. */
  aim: XY;
  aimScreen: XY;
  transform: Transform;
  trace: TraceImage | null;
  design: Design;
  /** Pivots worth drawing. */
  shown: (id: string) => boolean;
  activeId: string | null;
  w: number;
  h: number;
  touch: boolean;
}) {
  const clip = useId();
  const r = Math.min(84, Math.min(w, h) * 0.24);
  const c = placeLoupe(aimScreen, w, h, r, touch);
  // Enlarge until photo pixels are chunky, but no further: past that it is blur.
  const mag = trace ? Math.min(5, Math.max(2, 7 / (transform.scale * trace.scale))) : 3;
  const scale = transform.scale * mag;
  const sx = transform.flipX ? -1 : 1;
  const inner: Transform = { ...transform, scale, offsetX: c.x - sx * aim.x * scale, offsetY: c.y + aim.y * scale };
  const S = (p: XY) => worldToScreen(inner, p);
  const at = (id: string) => S(design.points.find((p) => p.id === id)!);
  const gap = 5;

  return (
    <g className="loupe" pointerEvents="none" data-mag={mag.toFixed(1)}>
      <clipPath id={clip}><circle cx={c.x} cy={c.y} r={r} /></clipPath>
      <circle cx={c.x} cy={c.y} r={r} className="loupe-bed" />
      <g clipPath={`url(#${clip})`}>
        {trace && (
          <image href={trace.src} width={trace.imgW} height={trace.imgH} transform={traceMatrix(trace, S)} preserveAspectRatio="none" />
        )}
        {design.links.filter((l) => shown(l.a) && shown(l.b)).map((l) => {
          const a = at(l.a);
          const b = at(l.b);
          return <line key={l.id} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="loupe-link" />;
        })}
        {design.points.filter((p) => p.id !== activeId && shown(p.id)).map((p) => (
          <SightMark key={p.id} at={S(p)} fixed={p.fixed} className={p.fixed ? 'is-fixed' : 'is-free'} />
        ))}
        <path
          className="loupe-cross-halo"
          d={`M${c.x - r},${c.y}H${c.x - gap}M${c.x + gap},${c.y}H${c.x + r}M${c.x},${c.y - r}V${c.y - gap}M${c.x},${c.y + gap}V${c.y + r}`}
        />
        <path
          className="loupe-cross"
          d={`M${c.x - r},${c.y}H${c.x - gap}M${c.x + gap},${c.y}H${c.x + r}M${c.x},${c.y - r}V${c.y - gap}M${c.x},${c.y + gap}V${c.y + r}`}
        />
        <circle cx={c.x} cy={c.y} r={1} className="loupe-dot" />
      </g>
      <circle cx={c.x} cy={c.y} r={r} className="loupe-rim" />
    </g>
  );
}
