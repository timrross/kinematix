/**
 * The side-on drawing. One canvas, three jobs:
 *  - **Tune**: drag a pivot and everything re-solves.
 *  - **Build**: add, join and delete pivots with an explicit tool.
 *  - **Trace**: line pivots up with bolts on a bike photo.
 *
 * All pointer input arrives at the <svg> and is resolved here by distance, not
 * by which element was on top: pivots on a real bike can sit closer together
 * than a fingertip, and the nearest one is the one that was meant.
 *
 * Fingers and mice differ on purpose when aiming. A mouse hovers, so it aims
 * before it presses and a press-drag can pan. A finger can't hover, so it aims
 * while it is down (with the magnifier above it) and places on release; two
 * fingers move the view.
 */

import {
  useEffect, useMemo, useRef, useState,
  type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent,
} from 'react';
import type { XY } from '../../kinematics/solver';
import type { SweepResult } from '../../kinematics/sweep';
import type { Metrics } from '../../kinematics/metrics';
import { useStore, ZOOM_MAX, ZOOM_MIN } from '../../state/store';
import { screenToWorld, worldToScreen } from '../../geometry/transform';
import { traceMatrix, traceToWorld } from '../../geometry/trace';
import { sameMechanism } from '../../state/useDerived';
import { useViewport } from './useViewport';
import { convexHull, PivotMark, Shock, SightMark, TravelDimension } from './glyphs';
import Loupe from './Loupe';

interface Props {
  sweep: SweepResult;
  metrics: Metrics | null;
  frameIndex: number;
  onFirstDrag: () => void;
}

/** Pointer travel (px) that turns a press into a drag. */
const DRAG_PX = 4;
/** Holding Shift slows a drag to this, for the last fraction of a millimetre. */
const SLOW = 0.2;

type Gesture =
  | { kind: 'pivot'; id: string; at: XY; raw: XY; moved: boolean }
  | { kind: 'pan'; at: XY; moved: boolean; click: 'deselect' | 'aim' | null }
  | { kind: 'aim' }
  | { kind: 'link' };

const distToSegment = (p: XY, a: XY, b: XY) => {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
};

export default function LinkageView({ sweep, metrics, frameIndex, onFirstDrag }: Props) {
  const {
    design, selectedId, snap, gridSize, showInstantCentre, dragging, zoom, pan, framing, viewEpoch,
    mode, tool, linkAnchor, trace, showPhoto, magnifier, calibrating, calibrationFirst, guide,
    compareTo, compareOn,
  } = useStore();
  const act = useStore.getState();

  const svgRef = useRef<SVGSVGElement>(null);
  const { size, transform, zoomAbout, toView } = useViewport(svgRef, {
    framing, viewEpoch, zoom, pan, design, metrics, trace,
  });
  const S = (p: XY) => worldToScreen(transform, p);

  const gesture = useRef<Gesture | null>(null);
  const fingers = useRef(new Map<number, XY>());
  const pinch = useRef<{ dist: number; zoom0: number; pan0: XY; mid: XY } | null>(null);
  /** Where the pointer is, for the magnifier and the rubber-band. */
  const [cursor, setCursor] = useState<XY | null>(null);
  const [touch, setTouch] = useState(false);

  const buildMode = mode === 'build';
  const photo = trace && showPhoto ? trace : null;
  const placing = buildMode && guide?.stage === 'place' ? guide.current : null;
  const aiming = calibrating || !!placing || (buildMode && tool === 'add' && !guide);
  /** Before the photo is scaled the model means nothing on it, so stay out of the way. */
  const modelHidden = buildMode && !!trace && (calibrating || guide?.stage === 'layout' || guide?.stage === 'scale');
  const onBolt = (id: string) => !guide || guide.stage !== 'place' || id === design.axleId || guide.placed.includes(id);

  const valid = sweep.structurallyValid && sweep.validTo >= 1;
  // Build shows the drawn (topped-out) geometry, never a mid-travel pose.
  const fi = buildMode || !valid ? 0 : Math.min(frameIndex, sweep.validTo);
  const frame = !buildMode && valid ? sweep.frames[fi] : null;
  const home = useMemo(
    () => new Map(design.points.map((p) => [p.id, { x: p.x, y: p.y }])),
    [design],
  );
  const pos = (id: string): XY => frame?.positions[id] ?? home.get(id)!;

  const snapWorld = (w: XY): XY => {
    const g = snap ? gridSize : 0.1;
    return { x: +(Math.round(w.x / g) * g).toFixed(2), y: +(Math.round(w.y / g) * g).toFixed(2) };
  };

  // --- hit testing ---
  function nearestPivot(v: XY, reach: number): string | null {
    let best: string | null = null;
    let bestD = reach;
    for (const p of design.points) {
      if (!onBolt(p.id)) continue;
      const s = S(pos(p.id));
      const d = Math.hypot(s.x - v.x, s.y - v.y);
      // Prefer the selected pivot on a near-tie, so stacked pivots stay workable.
      if (d - (p.id === selectedId ? 4 : 0) < bestD) { bestD = d; best = p.id; }
    }
    return best;
  }
  function nearestLink(v: XY, reach: number): string | null {
    let best: string | null = null;
    let bestD = reach;
    for (const l of design.links) {
      const d = distToSegment(v, S(pos(l.a)), S(pos(l.b)));
      if (d < bestD) { bestD = d; best = l.id; }
    }
    return best;
  }

  // --- actions shared by pointer and keyboard ---
  function placeAt(v: XY) {
    const w = screenToWorld(transform, v);
    if (calibrating) { act.addCalibrationClick(w); return; }
    const s = snapWorld(w);
    if (placing) act.placePivot(s.x, s.y);
    else act.addPivot(s.x, s.y);
  }
  function linkFrom(id: string) {
    if (!linkAnchor) act.setLinkAnchor(id);
    else if (id !== linkAnchor) act.addLinkBetween(linkAnchor, id);
    else act.setLinkAnchor(null);
  }

  // --- pointer ---
  function onDown(e: ReactPointerEvent) {
    const isTouch = e.pointerType === 'touch';
    const v = toView(e);
    setTouch(isTouch);
    if (isTouch) {
      fingers.current.set(e.pointerId, v);
      if (fingers.current.size === 2) { startPinch(); return; }
      if (fingers.current.size > 2) return;
    }
    if (e.button > 1) return;
    // Taking focus also makes any half-typed number field settle first.
    (document.activeElement as HTMLElement | null)?.blur?.();
    try { svgRef.current?.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
    if (e.button === 1) { e.preventDefault(); gesture.current = { kind: 'pan', at: v, moved: false, click: null }; return; }

    const reach = isTouch ? 24 : 16;
    if (aiming) {
      const hit = calibrating ? null : nearestPivot(v, placing ? 10 : reach);
      if (hit) { grab(hit, v); return; }
      gesture.current = isTouch ? { kind: 'aim' } : { kind: 'pan', at: v, moved: false, click: 'aim' };
      setCursor(v);
      return;
    }
    if (!modelHidden) {
      const hit = nearestPivot(v, reach);
      if (buildMode && tool === 'delete') {
        const link = hit ? null : nearestLink(v, isTouch ? 18 : 9);
        if (hit) { act.removePivot(hit); return; }
        if (link) { act.removeLinkById(link); return; }
      } else if (buildMode && tool === 'link') {
        if (hit) { linkFrom(hit); gesture.current = { kind: 'link' }; setCursor(v); return; }
        act.setLinkAnchor(null);
      } else if (hit) { grab(hit, v); return; }
    }
    gesture.current = { kind: 'pan', at: v, moved: false, click: 'deselect' };
  }

  function grab(id: string, v: XY) {
    if (id !== selectedId) act.selectPoint(id);
    // The drag starts from where the pivot is, not where the pointer is, so
    // grabbing one off-centre doesn't move it.
    gesture.current = { kind: 'pivot', id, at: v, raw: home.get(id)!, moved: false };
    svgRef.current?.querySelector<SVGElement>(`[data-pivot="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
  }

  function onMove(e: ReactPointerEvent) {
    const v = toView(e);
    if (e.pointerType === 'touch') {
      if (!fingers.current.has(e.pointerId)) return;
      fingers.current.set(e.pointerId, v);
      if (pinch.current) { movePinch(); return; }
    }
    const g = gesture.current;
    if (aiming || (buildMode && tool === 'link')) setCursor(v);
    if (!g || g.kind === 'aim' || g.kind === 'link') return;

    const dx = v.x - g.at.x;
    const dy = v.y - g.at.y;
    if (!g.moved) {
      if (Math.hypot(dx, dy) <= DRAG_PX) return;
      g.moved = true;
      if (g.kind === 'pivot') {
        act.setPlaying(false);
        act.setAnimPos(0);
        act.setDragging(true);
        onFirstDrag();
      }
    }
    g.at = v;
    if (g.kind === 'pan') {
      const now = useStore.getState();
      act.setView(now.zoom, { x: now.pan.x + dx, y: now.pan.y + dy });
      return;
    }
    const k = (e.shiftKey ? SLOW : 1) / transform.scale;
    g.raw = { x: g.raw.x + (transform.flipX ? -dx : dx) * k, y: g.raw.y - dy * k };
    const w = snapWorld(g.raw);
    act.updatePoint(g.id, w.x, w.y);
  }

  function onUp(e: ReactPointerEvent) {
    const v = toView(e);
    const cancelled = e.type === 'pointercancel';
    if (e.pointerType === 'touch') {
      fingers.current.delete(e.pointerId);
      if (pinch.current) {
        // The finger left behind must not start placing or dragging things.
        if (fingers.current.size === 0) pinch.current = null;
        return;
      }
      setCursor(null);
    }
    const g = gesture.current;
    gesture.current = null;
    if (!g) return;
    if (g.kind === 'pivot') { if (g.moved) act.setDragging(false); return; }
    if (cancelled) return;
    if (g.kind === 'aim') { placeAt(v); return; }
    if (g.kind === 'link') {
      // Press on one pivot, release on another: joined in a single stroke.
      const from = useStore.getState().linkAnchor;
      const to = nearestPivot(v, 24);
      if (from && to && to !== from) act.addLinkBetween(from, to);
      return;
    }
    if (g.moved) return;
    if (g.click === 'aim') placeAt(v);
    else if (g.click === 'deselect') act.selectPoint(null);
  }

  // --- two fingers: zoom and move the view together ---
  function twoFingers() {
    const [a, b] = [...fingers.current.values()];
    return { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
  }
  function startPinch() {
    if (gesture.current?.kind === 'pivot' && gesture.current.moved) act.setDragging(false);
    gesture.current = null;
    setCursor(null);
    const now = useStore.getState();
    pinch.current = { ...twoFingers(), zoom0: now.zoom, pan0: now.pan };
  }
  function movePinch() {
    const p = pinch.current;
    if (!p || fingers.current.size < 2) return;
    const now = twoFingers();
    const z = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, p.zoom0 * (now.dist / p.dist)));
    act.setView(z, zoomAbout(p.zoom0, p.pan0, z, p.mid, now.mid));
  }

  // --- wheel: zoom under the cursor; sideways (or Shift) pans ---
  // Registered by hand because React's onWheel is passive and can't stop the
  // page scrolling out from under the drawing.
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (ev: WheelEvent) => {
      ev.preventDefault();
      const s = useStore.getState();
      const unit = ev.deltaMode === 1 ? 16 : ev.deltaMode === 2 ? 400 : 1;
      if (!ev.ctrlKey && (ev.shiftKey || Math.abs(ev.deltaX) > Math.abs(ev.deltaY))) {
        s.setView(s.zoom, { x: s.pan.x - ev.deltaX * unit, y: s.pan.y - ev.deltaY * unit });
        return;
      }
      const dy = ev.deltaY * unit * (ev.ctrlKey ? 3 : 1); // ctrl+wheel is a trackpad pinch
      const z = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, s.zoom * Math.exp(-dy * 0.0018)));
      const v = toView(ev);
      s.setView(z, zoomAbout(s.zoom, s.pan, z, v, v));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [toView, zoomAbout]);

  // --- keyboard ---
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape' || ev.defaultPrevented) return;
      const t = ev.target as HTMLElement | null;
      if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
      const s = useStore.getState();
      s.selectPoint(null);
      s.setLinkAnchor(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  function onPivotKey(e: ReactKeyboardEvent, id: string) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (buildMode && tool === 'delete') act.removePivot(id);
      else if (buildMode && tool === 'link') linkFrom(id);
      else act.selectPoint(id);
      return;
    }
    if (buildMode && !guide && (e.key === 'Delete' || e.key === 'Backspace')) { e.preventDefault(); act.removePivot(id); return; }
    const dir = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] } as Record<string, number[]>)[e.key];
    if (!dir) return;
    e.preventDefault();
    act.selectPoint(id);
    nudge(id, dir[0], dir[1], e.altKey ? 0.1 : (snap ? gridSize : 1) * (e.shiftKey ? 5 : 1));
  }
  /** Screen directions: right is right, whichever way world x runs. */
  function nudge(id: string, right: number, up: number, step: number) {
    const p = home.get(id)!;
    const x = p.x + right * step * (transform.flipX ? -1 : 1);
    act.updatePoint(id, Math.round(x * 10) / 10, Math.round((p.y + up * step) * 10) / 10);
  }

  // --- what to draw ---
  const m = design.metrics;
  const axleHome = home.get(design.axleId)!;
  const frontAxle: XY = { x: axleHome.x - m.wheelbase, y: m.frontTyreRadius };
  const axleS = S(pos(design.axleId));
  const frontS = S(frontAxle);
  const groundY = S({ x: 0, y: 0 }).y;
  const line = (pts: XY[]) => pts.map((p, i) => { const s = S(p); return `${i ? 'L' : 'M'}${s.x.toFixed(1)},${s.y.toFixed(1)}`; }).join('');
  const hull = line(convexHull([...design.points.filter((p) => p.fixed), frontAxle])) + 'Z';
  const axlePath = metrics ? line(metrics.axlePath.map((a) => ({ x: axleHome.x + a.rearward, y: axleHome.y + a.vertical }))) : '';
  const ic = showInstantCentre && !buildMode && valid ? metrics?.instantCentre[fi]?.ic ?? null : null;
  const faint = !!photo;

  // Ghost of the "before" bike, only when it lines up with the pose on screen.
  const before = !buildMode && !guide && compareOn && fi === 0 && !sameMechanism(design, compareTo)
    ? new Map(compareTo.points.map((p) => [p.id, p])) : null;

  const neighbours = useMemo(() => {
    const out = new Map<string, string[]>();
    const add = (a: string, b: string) => { out.set(a, [...(out.get(a) ?? []), b]); };
    for (const l of [...design.links, { a: design.shock.frame, b: design.shock.link }]) { add(l.a, l.b); add(l.b, l.a); }
    return out;
  }, [design]);

  /** Labels sit opposite the bars meeting at a pivot, so they land in clear space. */
  function labelAt(id: string, s: XY) {
    let vx = 0;
    let vy = 0;
    for (const n of neighbours.get(id) ?? []) {
      const q = S(pos(n));
      const d = Math.hypot(q.x - s.x, q.y - s.y) || 1;
      vx += (q.x - s.x) / d;
      vy += (q.y - s.y) / d;
    }
    const len = Math.hypot(vx, vy);
    const dir = len < 0.2 ? { x: 0.88, y: -0.48 } : { x: -vx / len, y: -vy / len };
    const anchor = Math.abs(dir.x) < 0.34 ? 'middle' : dir.x > 0 ? 'start' : 'end';
    return { x: s.x + dir.x * 20, y: s.y + dir.y * 20 + (dir.y < 0 ? 0 : 9), anchor } as const;
  }

  // --- the magnifier ---
  const selected = selectedId && home.has(selectedId) ? selectedId : null;
  let aim: XY | null = null;
  let aimId: string | null = null;
  if (magnifier && !modelHidden && dragging && selected && (photo || touch)) { aim = home.get(selected)!; aimId = selected; }
  else if (magnifier && aiming && cursor && (photo || touch)) aim = screenToWorld(transform, cursor);
  // A selected pivot keeps its close-up, so nudging it can be judged by eye.
  else if (magnifier && !modelHidden && photo && buildMode && !aiming && selected) { aim = home.get(selected)!; aimId = selected; }

  const cls = ['linkage', buildMode ? 'build' : '', aiming ? 'aiming' : '', photo ? 'over-photo' : '', buildMode && tool !== 'select' ? `tool-${tool}` : ''].join(' ');

  return (
    <svg
      ref={svgRef}
      className={cls}
      viewBox={`0 0 ${size.w} ${size.h}`}
      // Focus is managed in onDown; the browser's own guess would undo it.
      onMouseDown={(e) => e.preventDefault()}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      onPointerLeave={(e) => { if (e.pointerType === 'mouse' && !gesture.current) setCursor(null); }}
      role="application"
      aria-label="Side view of the bike’s rear suspension. Tab to a pivot, then use the arrow keys to move it: 1 mm a press, 5 with Shift, 0.1 with Alt."
    >
      {photo && (
        <image
          href={photo.src}
          width={photo.imgW}
          height={photo.imgH}
          transform={traceMatrix(photo, S)}
          opacity={photo.opacity}
          preserveAspectRatio="none"
          data-testid="trace-photo"
        />
      )}

      {!modelHidden && (
        <>
          <line x1={0} y1={groundY} x2={size.w} y2={groundY} className="ground" />
          {!photo && <rect x={0} y={groundY} width={size.w} height={10} fill="url(#hatch)" />}
          <defs>
            <pattern id="hatch" width="26" height="11" patternUnits="userSpaceOnUse" y={groundY}>
              <line x1="26" y1="0" x2="15" y2="11" className="ground-hatch" />
            </pattern>
          </defs>
          {!photo && <path d={hull} className="frame-hull" />}
          <circle cx={frontS.x} cy={frontS.y} r={m.frontTyreRadius * transform.scale} className="tyre tyre-ref" />
          <circle cx={frontS.x} cy={frontS.y} r={3} className="hub hub-ref" />
          <circle cx={axleS.x} cy={axleS.y} r={m.rearTyreRadius * transform.scale} className={`tyre ${valid ? '' : 'tyre-invalid'} ${faint ? 'faint' : ''}`} />
          {axlePath && !placing && <path d={axlePath} className="axle-path" />}

          {before && compareTo.links.map((l) => {
            const a = S(before.get(l.a)!);
            const b = S(before.get(l.b)!);
            return <line key={l.id} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="before-link" />;
          })}

          {ic && Number.isFinite(ic.x) && Number.isFinite(ic.y) && (
            <g className="ic-group">
              {(metrics?.carrierRefs ?? []).map((id) => {
                const a = S(pos(id));
                const c = S(ic);
                return <line key={id} x1={a.x} y1={a.y} x2={c.x} y2={c.y} className="ic-line" />;
              })}
              <g transform={`translate(${S(ic).x.toFixed(1)},${S(ic).y.toFixed(1)})`}>
                <path d="M-10,0H10M0,-10V10" className="ic-cross" />
                <text x={12} y={22} className="ic-label">Instant centre</text>
              </g>
            </g>
          )}

          {design.links.filter((l) => onBolt(l.a) && onBolt(l.b)).map((l) => {
            const a = S(pos(l.a));
            const b = S(pos(l.b));
            return <line key={l.id} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className={`link ${valid ? '' : 'link-invalid'} ${faint ? 'faint' : ''}`} />;
          })}
          {buildMode && tool === 'link' && linkAnchor && home.has(linkAnchor) && cursor && (
            <line x1={S(pos(linkAnchor)).x} y1={S(pos(linkAnchor)).y} x2={cursor.x} y2={cursor.y} className="rubber-band" />
          )}
          {onBolt(design.shock.frame) && onBolt(design.shock.link) && (
            <Shock a={S(pos(design.shock.frame))} b={S(pos(design.shock.link))} valid={valid} faint={faint} />
          )}

          {design.points.filter((p) => onBolt(p.id)).map((p) => {
            const s = S(pos(p.id));
            const on = p.id === selectedId || p.id === linkAnchor;
            const lab = labelAt(p.id, s);
            const kind = p.fixed ? 'fixed' : 'free';
            return (
              <g key={p.id}>
                <circle
                  cx={s.x} cy={s.y} r={16}
                  className="pivot-hit"
                  data-pivot={p.id}
                  tabIndex={0}
                  role="button"
                  aria-label={`${p.name}, ${p.fixed ? 'fixed to the frame' : 'moves with the suspension'}. Arrow keys move it.`}
                  onKeyDown={(e) => onPivotKey(e, p.id)}
                />
                <circle cx={s.x} cy={s.y} r={18} className="pivot-focus-ring" />
                {photo
                  ? <SightMark at={s} fixed={p.fixed} className={`is-${kind} ${on ? 'is-on' : ''}`} />
                  : <PivotMark at={s} fixed={p.fixed} r={on ? 9 : 7} className={`pivot pivot-${kind} ${on ? 'pivot-selected' : ''}`} />}
                <text x={lab.x} y={lab.y} textAnchor={lab.anchor} className={`pivot-label pivot-name ${on || (buildMode && !photo) ? 'is-shown' : ''}`}>
                  {p.name}
                </text>
              </g>
            );
          })}

          {!buildMode && <TravelDimension home={S(axleHome)} now={axleS} worldTravel={pos(design.axleId).y - axleHome.y} />}
        </>
      )}

      {calibrating && calibrationFirst && trace && (() => {
        const a = S(traceToWorld(trace, calibrationFirst));
        return (
          <g>
            {cursor && <line x1={a.x} y1={a.y} x2={cursor.x} y2={cursor.y} className="rubber-band" />}
            <SightMark at={a} fixed={false} className="is-on" />
            <text x={a.x + 18} y={a.y - 12} className="calib-label">Rear axle</text>
          </g>
        );
      })()}

      {aim && (
        <Loupe
          aim={aim} aimScreen={S(aim)} transform={transform} trace={photo} design={design}
          shown={(id) => !modelHidden && onBolt(id)} activeId={aimId} w={size.w} h={size.h} touch={touch}
        />
      )}
    </svg>
  );
}
