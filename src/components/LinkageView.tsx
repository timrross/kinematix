/**
 * The side-on linkage view. Two modes share this canvas:
 *  - **Tune**: the live, draggable mechanism — drag a pivot and everything
 *    re-solves and re-plots. Dragging edits the home (fully-extended) geometry.
 *  - **Build**: a topology editor — an explicit tool (Select / Add / Link /
 *    Delete) drives the canvas, optionally over a traced bike photo.
 */

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import type { Design } from '../kinematics/model';
import type { SweepResult } from '../kinematics/sweep';
import type { XY } from '../kinematics/solver';
import type { Metrics } from '../kinematics/metrics';
import type { DesignOrigin, Mode, Tool, TraceImage } from '../state/store';
import {
  fitTransform,
  screenToWorld,
  unionBounds,
  worldToScreen,
  type Transform,
} from '../geometry/transform';

const VIEW_W = 1000;
const VIEW_H = 640;
const ZOOM_MIN = 0.25;
const ZOOM_MAX = 8;

interface Props {
  design: Design;
  sweep: SweepResult;
  metrics: Metrics | null;
  frameIndex: number;
  selectedId: string | null;
  snap: boolean;
  gridSize: number;
  showInstantCentre: boolean;
  zoom: number;
  pan: XY;
  // what the title block signs off on: does it move, and has it been touched
  status: 'ok' | 'warn' | 'bad';
  statusLabel: string;
  origin: DesignOrigin;
  dirty: boolean;
  // build mode
  mode: Mode;
  tool: Tool;
  linkAnchor: string | null;
  trace: TraceImage | null;
  calibrating: boolean;
  calibrationFirst: XY | null;
  onMovePoint: (id: string, x: number, y: number) => void;
  onDragRearAxle: (x: number) => void;
  onSelect: (id: string | null) => void;
  onGrabStart: () => void;
  onGrabEnd: () => void;
  onAddPivot: (x: number, y: number) => void;
  onLinkPivots: (a: string, b: string) => void;
  onDeletePivot: (id: string) => void;
  onDeleteLink: (id: string) => void;
  onSetLinkAnchor: (id: string | null) => void;
  onCalibrationClick: (world: XY) => void;
  onSetView: (zoom: number, pan: XY) => void;
}

/** Andrew's monotone-chain convex hull, for the front-triangle silhouette. */
function convexHull(pts: XY[]): XY[] {
  const p = [...pts].sort((a, b) => a.x - b.x || a.y - b.y);
  if (p.length < 3) return p;
  const cross = (o: XY, a: XY, b: XY) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: XY[] = [];
  for (const pt of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], pt) <= 0) lower.pop();
    lower.push(pt);
  }
  const upper: XY[] = [];
  for (let i = p.length - 1; i >= 0; i--) {
    const pt = p[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], pt) <= 0) upper.pop();
    upper.push(pt);
  }
  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

/**
 * Flat-top hexagon — the "bolt head" glyph. Frame-fixed pivots are drawn as
 * hexagons and moving pivots as circles, so the two kinds stay distinguishable
 * in greyscale or with any colour-vision deficiency (colour alone would fail).
 */
function hexPath(cx: number, cy: number, r: number): string {
  let d = '';
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 3) * i;
    d += `${i === 0 ? 'M' : 'L'}${(cx + r * Math.cos(a)).toFixed(2)},${(cy + r * Math.sin(a)).toFixed(2)}`;
  }
  return `${d} Z`;
}

export default function LinkageView(props: Props) {
  const {
    design, sweep, metrics, frameIndex, selectedId, snap, gridSize, showInstantCentre, zoom, pan,
    status, statusLabel, origin, dirty,
    mode, tool, linkAnchor, trace, calibrating, calibrationFirst,
    onMovePoint, onDragRearAxle, onSelect, onGrabStart, onGrabEnd,
    onAddPivot, onLinkPivots, onDeletePivot, onDeleteLink, onSetLinkAnchor, onCalibrationClick,
    onSetView,
  } = props;

  const svgRef = useRef<SVGSVGElement>(null);
  const dragRef = useRef<string | null>(null);
  const pendingRef = useRef<{ id: string; x: number; y: number } | null>(null);
  // The element holding the pointer capture, so we release exactly what we took.
  const captureRef = useRef<{ el: Element; pointerId: number } | null>(null);
  const [rubber, setRubber] = useState<XY | null>(null); // viewBox coords of the link rubber-band end
  // Active touch pointers (viewBox coords) and the in-flight pinch gesture.
  const touchesRef = useRef<Map<number, XY>>(new Map());
  const pinchRef = useRef<{ startDist: number; zoom0: number; b0: XY } | null>(null);

  const buildMode = mode === 'build';
  const valid = sweep.structurallyValid && sweep.frames.length > 0;
  const lastValid = sweep.validTo >= 0 ? sweep.validTo : 0;
  // Build mode edits and shows the home (drawn) geometry.
  const fi = buildMode ? 0 : valid ? Math.min(frameIndex, lastValid) : 0;
  const frame = buildMode ? null : valid ? sweep.frames[fi] : null;

  const homeById = useMemo(
    () => Object.fromEntries(design.points.map((p) => [p.id, { x: p.x, y: p.y }])),
    [design],
  );
  const pos = (id: string): XY => (frame ? frame.positions[id] : homeById[id]);

  const homeAxle = homeById[design.axleId] ?? { x: 0, y: 0 };
  const frontAxle: XY = {
    x: homeAxle.x - design.metrics.wheelbase,
    y: design.metrics.frontTyreRadius,
  };

  const transform: Transform = useMemo(() => {
    const samples: XY[] = [];
    for (const p of design.points) samples.push({ x: p.x, y: p.y });
    if (metrics) {
      for (const ap of metrics.axlePath) samples.push({ x: homeAxle.x + ap.rearward, y: homeAxle.y + ap.vertical });
    }
    const rR = design.metrics.rearTyreRadius;
    const fR = design.metrics.frontTyreRadius;
    samples.push({ x: homeAxle.x + rR, y: 0 }, { x: homeAxle.x - rR, y: homeAxle.y + rR });
    samples.push({ x: frontAxle.x + fR, y: 0 }, { x: frontAxle.x - fR, y: frontAxle.y + fR });
    samples.push({ x: homeAxle.x, y: 0 }, { x: frontAxle.x, y: 0 });
    // Keep a traced photo framed. World x DECREASES across the photo (px0 = the
    // rear/left edge at the higher x), so its far edge is at originX − w.
    if (trace) {
      const w = trace.imgW * trace.worldScale;
      const h = trace.imgH * trace.worldScale;
      samples.push(
        { x: trace.originX, y: trace.originY },
        { x: trace.originX - w, y: trace.originY },
        { x: trace.originX, y: trace.originY - h },
        { x: trace.originX - w, y: trace.originY - h },
      );
    }
    const base = fitTransform(unionBounds(samples, 40), VIEW_W, VIEW_H);
    // Apply the user's zoom about the view centre, then the pan offset
    // (1, {0,0} = auto-fit everything centred).
    if (zoom === 1 && pan.x === 0 && pan.y === 0) return base;
    const cx = VIEW_W / 2;
    const cy = VIEW_H / 2;
    return {
      ...base,
      scale: base.scale * zoom,
      offsetX: cx + (base.offsetX - cx) * zoom + pan.x,
      offsetY: cy + (base.offsetY - cy) * zoom + pan.y,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [design, metrics, trace, zoom, pan]);

  const S = (p: XY) => worldToScreen(transform, p);

  function pointerToView(e: ReactPointerEvent): XY {
    const svg = svgRef.current!;
    // Use the real screen→user-space matrix so the mapping is exact regardless
    // of viewBox letterboxing (preserveAspectRatio) or any CSS scaling — a naive
    // bounding-rect ratio is wrong whenever the rendered aspect ≠ the viewBox.
    const ctm = svg.getScreenCTM();
    if (ctm) {
      const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
      return { x: p.x, y: p.y };
    }
    const rect = svg.getBoundingClientRect();
    return { x: ((e.clientX - rect.left) / rect.width) * VIEW_W, y: ((e.clientY - rect.top) / rect.height) * VIEW_H };
  }
  function pointerToWorld(e: ReactPointerEvent): XY {
    return screenToWorld(transform, pointerToView(e));
  }
  function snapWorld(w: XY): XY {
    return snap
      ? { x: Math.round(w.x / gridSize) * gridSize, y: Math.round(w.y / gridSize) * gridSize }
      : { x: Math.round(w.x * 10) / 10, y: Math.round(w.y * 10) / 10 };
  }

  /** Hit-test for the pivot nearest the pointer (used when linking). */
  function pivotAt(e: ReactPointerEvent): string | null {
    const v = pointerToView(e);
    let best: string | null = null;
    let bestD = 22;
    for (const p of design.points) {
      const s = S(pos(p.id));
      const d = Math.hypot(s.x - v.x, s.y - v.y);
      if (d < bestD) { bestD = d; best = p.id; }
    }
    return best;
  }

  // --- tune-mode select + drag (also the Select tool in build mode) ---
  const DRAG_THRESHOLD = 4;
  function applyMove(e: ReactPointerEvent, id: string) {
    const w = snapWorld(pointerToWorld(e));
    // In Build mode the rear axle is grounded: drag only sets its x (the
    // wheelbase); its height is locked to the rear tyre radius.
    if (buildMode && id === design.axleId) { onDragRearAxle(w.x); return; }
    onMovePoint(id, w.x, w.y);
  }
  /**
   * One press does both jobs: it selects the pivot AND arms a pending drag.
   * (Previously an unselected pivot returned early, so a cold user had to press,
   * release, then press again before a drag registered.) The DRAG_THRESHOLD
   * below still separates a click from a move: a press that never travels
   * further than the threshold stays a plain select.
   */
  function selectDown(e: ReactPointerEvent, id: string) {
    e.preventDefault();
    if (id !== selectedId) onSelect(id);
    const el = e.currentTarget as Element;
    try { el.setPointerCapture(e.pointerId); captureRef.current = { el, pointerId: e.pointerId }; } catch { /* ignore */ }
    pendingRef.current = { id, x: e.clientX, y: e.clientY };
  }

  /** Keyboard / Enter equivalent of a press on a pivot. */
  function activatePivot(id: string) {
    if (buildMode) {
      if (tool === 'delete') { onDeletePivot(id); return; }
      if (tool === 'link') {
        if (!linkAnchor) onSetLinkAnchor(id);
        else if (id !== linkAnchor) { onLinkPivots(linkAnchor, id); setRubber(null); }
        else { onSetLinkAnchor(null); setRubber(null); }
        return;
      }
    }
    onSelect(id);
  }

  /** Arrow-key nudging: 1 mm, 5 mm with Shift, or one grid step when snapping. */
  const NUDGE: Record<string, XY> = {
    ArrowLeft: { x: -1, y: 0 },
    ArrowRight: { x: 1, y: 0 },
    ArrowUp: { x: 0, y: 1 },
    ArrowDown: { x: 0, y: -1 },
  };
  function onPivotKeyDown(e: ReactKeyboardEvent<SVGCircleElement>, id: string) {
    if (e.key === 'Escape') {
      e.preventDefault();
      onSelect(null);
      onSetLinkAnchor(null);
      e.currentTarget.blur();
      return;
    }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      activatePivot(id);
      return;
    }
    const dir = NUDGE[e.key];
    if (!dir) return;
    // Only the Select tool moves things; Add/Link/Delete own the arrow keys' pivot.
    if (buildMode && tool !== 'select') return;
    e.preventDefault();
    if (id !== selectedId) onSelect(id);
    const home = homeById[id];
    if (!home) return;
    const step = (snap ? gridSize : 1) * (e.shiftKey ? 5 : 1);
    // Screen-right must move the pivot right on screen, whichever way x is mirrored.
    const sx = transform.flipX ? -1 : 1;
    const w = snapWorld({ x: home.x + dir.x * step * sx, y: home.y + dir.y * step });
    // Build mode grounds the rear axle: only its x (the wheelbase) is editable.
    if (buildMode && id === design.axleId) { if (dir.x) onDragRearAxle(w.x); return; }
    onMovePoint(id, w.x, w.y);
  }

  // --- unified pointer dispatch ---
  function onPivotDown(e: ReactPointerEvent, id: string) {
    e.preventDefault();
    // A second finger landing is the start of a pinch, not a pivot action.
    if (e.pointerType === 'touch' && touchesRef.current.size >= 1) return;
    if (calibrating) { onCalibrationClick(pointerToWorld(e)); return; }
    if (buildMode) {
      if (tool === 'delete') { onDeletePivot(id); return; }
      if (tool === 'add') { onSelect(id); return; }
      if (tool === 'link') {
        if (!linkAnchor) { onSetLinkAnchor(id); setRubber(S(pos(id))); }
        else if (id !== linkAnchor) { onLinkPivots(linkAnchor, id); setRubber(null); }
        else { onSetLinkAnchor(null); setRubber(null); }
        return;
      }
    }
    selectDown(e, id); // select tool / tune
  }

  function onBgDown(e: ReactPointerEvent) {
    if (e.pointerType === 'touch' && touchesRef.current.size >= 1) return; // second finger → pinch
    if (calibrating) { onCalibrationClick(pointerToWorld(e)); return; }
    // Pressing empty canvas always clears the selection (both modes).
    if (!buildMode) { onSelect(null); return; }
    if (tool === 'add') { const w = snapWorld(pointerToWorld(e)); onAddPivot(w.x, w.y); return; }
    if (tool === 'link') { onSetLinkAnchor(null); setRubber(null); return; }
    if (tool === 'select') onSelect(null);
  }

  // --- pinch-to-zoom (two-finger) ---
  const CX = VIEW_W / 2;
  const CY = VIEW_H / 2;
  function twoTouches(): [XY, XY] | null {
    const pts = [...touchesRef.current.values()];
    return pts.length >= 2 ? [pts[0], pts[1]] : null;
  }
  function beginPinch() {
    const t = twoTouches();
    if (!t) return;
    const [a, b] = t;
    const c0: XY = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const startDist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
    // Base-space point under the centroid now (invert the live zoom+pan), so we
    // can keep that point pinned under the fingers as the gesture scales/moves.
    const b0: XY = { x: CX + (c0.x - CX - pan.x) / zoom, y: CY + (c0.y - CY - pan.y) / zoom };
    pinchRef.current = { startDist, zoom0: zoom, b0 };
    // Abandon any single-finger select/drag that may have started.
    if (dragRef.current) { onGrabEnd(); dragRef.current = null; }
    pendingRef.current = null;
  }
  function updatePinch() {
    const pr = pinchRef.current;
    const t = twoTouches();
    if (!pr || !t) return;
    const [a, b] = t;
    const c1: XY = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
    const zoom1 = Math.min(8, Math.max(0.25, pr.zoom0 * (dist / pr.startDist)));
    const newPan: XY = { x: c1.x - CX - (pr.b0.x - CX) * zoom1, y: c1.y - CY - (pr.b0.y - CY) * zoom1 };
    onSetView(zoom1, newPan);
  }
  function onSvgDown(e: ReactPointerEvent) {
    if (e.pointerType !== 'touch') return;
    touchesRef.current.set(e.pointerId, pointerToView(e));
    if (touchesRef.current.size === 2) beginPinch();
  }

  // --- wheel / trackpad zoom, anchored under the cursor ---
  // Registered manually because React's onWheel is passive: preventDefault there
  // is ignored and the page would scroll out from under the drawing. Scoped to
  // the SVG, so the rest of the page scrolls normally.
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    function onWheel(ev: WheelEvent) {
      ev.preventDefault();
      const el = svgRef.current;
      if (!el) return;
      const ctm = el.getScreenCTM();
      if (!ctm) return;
      const v = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(ctm.inverse());
      // Normalise line/page deltas to pixels; ctrl+wheel is a trackpad pinch.
      const unit = ev.deltaMode === 1 ? 16 : ev.deltaMode === 2 ? 400 : 1;
      const dy = ev.deltaY * unit * (ev.ctrlKey ? 3 : 1);
      const z1 = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, zoom * Math.exp(-dy * 0.0018)));
      if (z1 === zoom) return;
      // Keep the base-space point under the cursor pinned as the scale changes.
      const b0: XY = { x: CX + (v.x - CX - pan.x) / zoom, y: CY + (v.y - CY - pan.y) / zoom };
      onSetView(z1, { x: v.x - CX - (b0.x - CX) * z1, y: v.y - CY - (b0.y - CY) * z1 });
    }
    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onWheel);
  }, [zoom, pan, onSetView, CX, CY]);

  // Escape clears the selection even when focus never reached a pivot handle.
  useEffect(() => {
    if (!selectedId && !linkAnchor) return;
    function onKey(ev: KeyboardEvent) {
      if (ev.key !== 'Escape' || ev.defaultPrevented) return;
      const t = ev.target as HTMLElement | null;
      // Leave typing and dialogs alone — Escape belongs to them there.
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.closest('dialog,[role="dialog"]'))) return;
      onSelect(null);
      onSetLinkAnchor(null);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedId, linkAnchor, onSelect, onSetLinkAnchor]);

  function onMove(e: ReactPointerEvent) {
    if (e.pointerType === 'touch' && touchesRef.current.has(e.pointerId)) {
      touchesRef.current.set(e.pointerId, pointerToView(e));
      if (pinchRef.current) { e.preventDefault(); updatePinch(); return; }
    }
    if (buildMode && tool === 'link' && linkAnchor) { setRubber(pointerToView(e)); return; }
    if (dragRef.current) { applyMove(e, dragRef.current); return; }
    const pending = pendingRef.current;
    if (pending) {
      const moved = Math.hypot(e.clientX - pending.x, e.clientY - pending.y);
      if (moved > DRAG_THRESHOLD) {
        dragRef.current = pending.id;
        pendingRef.current = null;
        onGrabStart();
        applyMove(e, pending.id);
      }
    }
  }
  function onUp(e: ReactPointerEvent) {
    if (e.pointerType === 'touch' && touchesRef.current.has(e.pointerId)) {
      touchesRef.current.delete(e.pointerId);
      if (touchesRef.current.size < 2) pinchRef.current = null; // pinch needs two
    }
    // Linking also completes on release over a different pivot (press-drag).
    if (buildMode && tool === 'link' && linkAnchor) {
      const id = pivotAt(e);
      if (id && id !== linkAnchor) { onLinkPivots(linkAnchor, id); setRubber(null); }
    }
    const wasDragging = dragRef.current !== null;
    const cap = captureRef.current;
    if (cap && cap.pointerId === e.pointerId) {
      try { cap.el.releasePointerCapture(cap.pointerId); } catch { /* ignore */ }
      captureRef.current = null;
    }
    dragRef.current = null;
    pendingRef.current = null;
    if (wasDragging) onGrabEnd();
  }

  // --- geometry to draw ---
  const groundY = S({ x: 0, y: 0 }).y;
  const rearAxleS = S(pos(design.axleId));
  const frontAxleS = S(frontAxle);
  const rR = design.metrics.rearTyreRadius * transform.scale;
  const fR = design.metrics.frontTyreRadius * transform.scale;

  const fixedPts = design.points.filter((p) => p.fixed).map((p) => ({ x: p.x, y: p.y }));
  const hull = convexHull([...fixedPts, frontAxle, { x: homeAxle.x, y: 0 }]);
  const hullPath = hull.map((p) => S(p)).map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ') + ' Z';

  const axlePathD = metrics
    ? metrics.axlePath
        .map((ap) => S({ x: homeAxle.x + ap.rearward, y: homeAxle.y + ap.vertical }))
        .map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
        .join(' ')
    : '';

  const ic = valid && metrics ? metrics.instantCentre[fi]?.ic ?? null : null;
  const carrierRefs = metrics?.carrierRefs ?? null;

  const groundPivotCount = useMemo(() => {
    const fixedIds = new Set(design.points.filter((p) => p.fixed).map((p) => p.id));
    const used = new Set<string>();
    for (const l of design.links) {
      if (fixedIds.has(l.a)) used.add(l.a);
      if (fixedIds.has(l.b)) used.add(l.b);
    }
    return used.size;
  }, [design]);

  const bindsEarly = valid && sweep.validTo < sweep.frames.length - 1;

  /** Everything each pivot is physically tied to — links plus the shock. */
  const neighbours = useMemo(() => {
    const m = new Map<string, string[]>();
    const add = (a: string, b: string) => { const l = m.get(a); if (l) l.push(b); else m.set(a, [b]); };
    for (const l of design.links) { add(l.a, l.b); add(l.b, l.a); }
    add(design.shock.frame, design.shock.link);
    add(design.shock.link, design.shock.frame);
    return m;
  }, [design]);

  /**
   * Where a pivot's label should sit: opposite the average direction of the
   * members meeting at it, so text lands in clear space instead of on top of a
   * link, the spring glyph or another label.
   */
  function labelPlacement(id: string, s: XY) {
    let vx = 0;
    let vy = 0;
    for (const n of neighbours.get(id) ?? []) {
      const q = S(pos(n));
      const d = Math.hypot(q.x - s.x, q.y - s.y) || 1;
      vx += (q.x - s.x) / d;
      vy += (q.y - s.y) / d;
    }
    const m = Math.hypot(vx, vy);
    const dir = m < 0.2 ? { x: 0.88, y: -0.48 } : { x: -vx / m, y: -vy / m };
    const R = 19;
    return {
      x: s.x + dir.x * R,
      y: s.y + dir.y * R + (dir.y < 0 ? 0 : 9),
      anchor: Math.abs(dir.x) < 0.34 ? 'middle' : dir.x > 0 ? 'start' : 'end',
      /** Second line stacks away from the pivot, never back across it. */
      step: dir.y < 0 ? -13 : 13,
    } as const;
  }

  const roleOf = (id: string): string | null => {
    if (id === design.axleId) return 'AXLE';
    if (id === design.bbId) return 'BB';
    if (id === design.shock.frame) return 'FRAME';
    if (id === design.shock.link) return 'SHOCK';
    return null;
  };

  /** Plain-language "what is this and what does moving it do". */
  const describe = (p: { id: string; name: string; fixed: boolean }): string => {
    const kind = p.fixed ? 'Bolted to the frame' : 'Moves with the suspension';
    let effect: string;
    if (p.id === design.axleId) effect = 'drag it to change chainstay length and where the wheel sits';
    else if (p.id === design.bbId) effect = 'the chainring centre — it sets the anti-squat reference';
    else if (p.id === design.shock.frame) effect = 'drag it to change the shock angle and how hard the linkage drives it';
    else if (p.id === design.shock.link) effect = 'drag it to change leverage ratio and progression';
    else if (p.fixed) effect = 'drag it to reshape the linkage geometry';
    else effect = 'drag it to reshape the axle path and leverage curve';
    return `${p.name} — ${kind}; ${effect}.`;
  };

  // Annotations (orientation note + key) step aside while a photo is being
  // traced or calibrated: that job needs an uncluttered image.
  const annotationsHidden = calibrating || (buildMode && !!trace);

  // Image backdrop screen rect — the bounding box of the world rect's corners,
  // so it sits correctly (and un-mirrored) regardless of the x-flip.
  const traceRect = trace
    ? (() => {
        const wW = trace.imgW * trace.worldScale;
        const wH = trace.imgH * trace.worldScale;
        // World x decreases across the photo (px0 = left = rear at the higher x).
        const c1 = S({ x: trace.originX, y: trace.originY });
        const c2 = S({ x: trace.originX - wW, y: trace.originY - wH });
        return { x: Math.min(c1.x, c2.x), y: Math.min(c1.y, c2.y), w: Math.abs(c2.x - c1.x), h: Math.abs(c2.y - c1.y) };
      })()
    : null;

  return (
    <svg
      ref={svgRef}
      className={`linkage ${buildMode ? 'build' : ''} ${calibrating ? 'calibrating' : ''}`}
      viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
      onPointerDown={onSvgDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      role="application"
      aria-label={
        buildMode
          ? 'Drawing of the bike’s rear suspension. Tab to a pivot, then use the arrow keys to move it, or use the toolbar to add, join and delete pivots.'
          : 'Drawing of the bike’s rear suspension. Tab to a pivot, then drag it or use the arrow keys to move it and watch the rest of the suspension follow.'
      }
    >
      {/* Background tap target — captures empty-canvas presses in both modes
          (adding/linking in Build, and clearing the selection anywhere). */}
      <rect x={0} y={0} width={VIEW_W} height={VIEW_H} style={{ pointerEvents: 'auto', fill: 'transparent' }} onPointerDown={onBgDown} />

      {/* traced photo backdrop (build mode only) */}
      {buildMode && trace && traceRect && (
        <image
          href={trace.src}
          x={traceRect.x}
          y={traceRect.y}
          width={traceRect.w}
          height={traceRect.h}
          opacity={trace.opacity}
          preserveAspectRatio="none"
          style={{ pointerEvents: 'none' }}
        />
      )}

      {/* ground line + drafting "fixed" hatching */}
      <line x1={0} y1={groundY} x2={VIEW_W} y2={groundY} className="ground" />
      {Array.from({ length: Math.ceil(VIEW_W / 26) + 1 }, (_, i) => {
        const x = i * 26;
        return <line key={`h${i}`} x1={x} y1={groundY} x2={x - 11} y2={groundY + 11} className="ground-hatch" />;
      })}

      {/* front triangle hint */}
      <path d={hullPath} className="frame-hull" />

      {/* wheels — the front one is drawn dashed because it is a reference circle
          placed from the wheelbase figure, not measured geometry */}
      <circle cx={frontAxleS.x} cy={frontAxleS.y} r={fR} className="tyre tyre-ref" />
      <circle cx={frontAxleS.x} cy={frontAxleS.y} r={3} className="hub hub-ref" />
      <circle cx={rearAxleS.x} cy={rearAxleS.y} r={rR} className={`tyre ${valid ? '' : 'tyre-invalid'}`} />
      <circle cx={rearAxleS.x} cy={rearAxleS.y} r={3} className="hub" />

      {/* what you are looking at: the front wheel is a reference, not a measurement */}
      {!annotationsHidden && (
        <g className="annot-group">
          <line x1={frontAxleS.x} y1={frontAxleS.y - fR} x2={frontAxleS.x} y2={frontAxleS.y - fR - 14} className="annot-leader" />
          <text x={frontAxleS.x} y={frontAxleS.y - fR - 20} textAnchor="middle" className="annot">
            {`Front wheel · drawn from ${design.metrics.wheelbase.toFixed(0)} mm wheelbase${design.metrics.touched ? '' : ' (estimate)'}`}
          </text>
        </g>
      )}

      {/* axle path trace */}
      {axlePathD && <path d={axlePathD} className="axle-path" />}

      {/* instant-centre construction */}
      {showInstantCentre && ic && Number.isFinite(ic.x) && Number.isFinite(ic.y) && (
        <g className="ic-group">
          {(carrierRefs ?? [design.axleId]).map((id) => {
            const a = S(pos(id));
            const icS = S(ic);
            return <line key={id} x1={a.x} y1={a.y} x2={icS.x} y2={icS.y} className={`ic-line ${id === design.axleId ? 'ic-line-axle' : ''}`} />;
          })}
          <g transform={`translate(${S(ic).x.toFixed(1)},${S(ic).y.toFixed(1)})`}>
            <circle r={6} className="ic-dot" />
            <line x1={-10} y1={0} x2={10} y2={0} className="ic-cross" />
            <line x1={0} y1={-10} x2={0} y2={10} className="ic-cross" />
            <text x={12} y={-8} className="ic-label">IC</text>
          </g>
        </g>
      )}

      {/* links */}
      {design.links.map((l) => {
        const a = S(pos(l.a));
        const b = S(pos(l.b));
        return <line key={l.id} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className={`link ${valid ? '' : 'link-invalid'}`} />;
      })}

      {/* link delete hit-lines (build mode, delete tool) */}
      {buildMode && tool === 'delete' && design.links.map((l) => {
        const a = S(pos(l.a));
        const b = S(pos(l.b));
        return (
          <line
            key={`hit-${l.id}`}
            x1={a.x} y1={a.y} x2={b.x} y2={b.y}
            stroke="transparent" strokeWidth={16}
            style={{ pointerEvents: 'stroke', cursor: 'pointer' }}
            onPointerDown={(e) => { e.preventDefault(); onDeleteLink(l.id); }}
          />
        );
      })}

      {/* rubber-band while linking */}
      {buildMode && tool === 'link' && linkAnchor && rubber && (
        <line x1={S(pos(linkAnchor)).x} y1={S(pos(linkAnchor)).y} x2={rubber.x} y2={rubber.y} className="rubber-band" />
      )}

      {/* shock */}
      <Shock a={S(pos(design.shock.frame))} b={S(pos(design.shock.link))} valid={valid} />

      {/* pivots */}
      {design.points.map((p) => {
        const s = S(pos(p.id));
        const selected = p.id === selectedId;
        const anchored = p.id === linkAnchor;
        const cls = ['pivot', p.fixed ? 'pivot-fixed' : 'pivot-free', selected ? 'pivot-selected' : '', anchored ? 'pivot-anchored' : ''].join(' ');
        const role = buildMode ? roleOf(p.id) : null;
        const cursor = buildMode && (tool === 'delete') ? 'pointer' : buildMode && tool === 'link' ? 'crosshair' : undefined;
        const r = selected || anchored ? 9 : 7;
        const lab = labelPlacement(p.id, s);
        return (
          <g key={p.id}>
            {/* The handle: the only pointer target, and the only tab stop. */}
            <circle
              cx={s.x} cy={s.y} r={20}
              className="pivot-hit"
              style={cursor ? { cursor } : undefined}
              tabIndex={0}
              role="button"
              aria-label={`${p.name}, ${p.fixed ? 'fixed to the frame' : 'moves with the suspension'}. Arrow keys move it.`}
              onPointerDown={(e) => onPivotDown(e, p.id)}
              onKeyDown={(e) => onPivotKeyDown(e, p.id)}
            >
              <title>{describe(p)}</title>
            </circle>
            {/* Keyboard focus ring — a sibling so CSS :focus-visible can reveal it. */}
            <circle cx={s.x} cy={s.y} r={r + 7} className="pivot-focus-ring" />
            {/* Frame-fixed pivots are hexagons (bolted down), moving pivots are
               circles (bearings) — shape carries the distinction, not just colour. */}
            {p.fixed
              ? <path d={hexPath(s.x, s.y, r + 1)} className={cls} />
              : <circle cx={s.x} cy={s.y} r={r} className={cls} />}
            {/* The name is always up for the selected/anchored pivot, and comes up
               on hover or keyboard focus for every other one (CSS-driven, so it
               costs no re-render mid-drag). */}
            <text
              x={lab.x}
              y={lab.y}
              textAnchor={lab.anchor}
              className={`pivot-label pivot-name ${selected || anchored ? 'is-shown' : ''}`}
            >
              {p.name}
            </text>
            {role && <text x={lab.x} y={lab.y + lab.step} textAnchor={lab.anchor} className="role-badge">{role}</text>}
          </g>
        );
      })}

      {/* calibration markers */}
      {calibrating && calibrationFirst && (
        <g>
          <circle cx={S(calibrationFirst).x} cy={S(calibrationFirst).y} r={6} className="calib-dot" />
          <text x={S(calibrationFirst).x + 10} y={S(calibrationFirst).y - 8} className="calib-label">1</text>
        </g>
      )}

      {/* live travel dimension (tune mode) */}
      {!buildMode && (
        <TravelDimension home={S(homeAxle)} now={S(pos(design.axleId))} tyreR={rR} worldTravel={pos(design.axleId).y - homeAxle.y} />
      )}

      {/* orientation note — sits directly above the title block */}
      {!annotationsHidden && (
        <g className="annot-group">
          <text x={13} y={VIEW_H - 99} className="annot annot-caps">Rear half of the bike · drive side</text>
          <text x={13} y={VIEW_H - 85} className="annot annot-caps">
            {transform.flipX ? 'Rear wheel left · front wheel right' : 'Rear wheel right · front wheel left'}
          </text>
        </g>
      )}

      {/* title block (drafting corner) */}
      <TitleBlock
        name={design.name}
        source={SOURCE_WORD[origin.kind] ?? SOURCE_WORD.default}
        travel={metrics ? `${metrics.totalTravel.toFixed(0)} mm` : '—'}
        mechanism={groundPivotCount <= 1 ? 'Single pivot' : 'Four-bar linkage'}
        status={status}
        statusLabel={statusLabel}
        stamp={
          dirty
            ? { text: 'EDITED', edited: true }
            // A share link doesn't touch the rider's own saved session until
            // they actually change something — say so rather than implying it's
            // safely theirs.
            : { text: origin.kind === 'share' ? 'UNSAVED' : 'SAVED', edited: false }
        }
        viewH={VIEW_H}
      />

      {/* the drawing's key */}
      {!annotationsHidden && (
        <Legend
          buildMode={buildMode}
          showIC={!!(showInstantCentre && ic)}
          showAxlePath={!!axlePathD}
          viewW={VIEW_W}
          viewH={VIEW_H}
        />
      )}

      {/* invalid / binding banners */}
      {!valid && !buildMode && (
        <text x={VIEW_W / 2} y={40} className="banner banner-invalid" textAnchor="middle">
          {sweep.structuralMessage ?? 'Won’t move — the bars can’t reach each other in this shape. Drag a pivot closer.'}
        </text>
      )}
      {bindsEarly && valid && !buildMode && (
        <text x={VIEW_W / 2} y={40} className="banner banner-warn" textAnchor="middle">
          Jams part-way — only {Math.round((sweep.validTo / (sweep.frames.length - 1)) * 100)}% of the travel actually works
        </text>
      )}
    </svg>
  );
}

/** Drafting-style vertical dimension line showing live wheel travel. */
function TravelDimension({ home, now, tyreR, worldTravel }: { home: XY; now: XY; tyreR: number; worldTravel: number }) {
  if (Math.abs(worldTravel) < 2) return null;
  const x = now.x + tyreR + 16;
  const top = Math.min(home.y, now.y);
  const bot = Math.max(home.y, now.y);
  const mid = (top + bot) / 2;
  return (
    <g>
      <line x1={home.x} y1={home.y} x2={x + 6} y2={home.y} className="dim-tick" />
      <line x1={now.x} y1={now.y} x2={x + 6} y2={now.y} className="dim-tick" />
      <line x1={x} y1={top} x2={x} y2={bot} className="dim-line" />
      <path d={`M${x - 4},${top + 7} L${x},${top} L${x + 4},${top + 7}`} fill="none" className="dim-line" />
      <path d={`M${x - 4},${bot - 7} L${x},${bot} L${x + 4},${bot - 7}`} fill="none" className="dim-line" />
      <text x={x + 9} y={mid + 4} className="dim-label">{Math.abs(worldTravel).toFixed(0)} mm</text>
    </g>
  );
}

/** Where the design came from. Kept to ~12 characters: this is a caption on the
 *  name, and the name is what the rider is actually reading. */
const SOURCE_WORD: Record<string, string> = {
  restored: 'last session',
  share: 'share link',
  preset: 'example',
  file: 'file',
  new: 'new',
  default: 'example',
};

/** Plain-language reading of the state LED — no jargon, no "solver". */
const STATUS_HINT: Record<'ok' | 'warn' | 'bad', string> = {
  ok: 'The linkage moves cleanly through its whole travel.',
  warn: 'The linkage jams part-way down, so the numbers stop short of full travel. Try moving a pivot.',
  bad: 'These pivots can’t move as a linkage at all. Check the links and the shock mounts.',
};

/** Long names would run under the revision stamp; clip rather than overlap. */
function fit(s: string, max: number) {
  return s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`;
}

/**
 * Drafting-style title block in the lower-left corner — the drawing signing
 * itself off. A real title block carries the drawing's name, what it is, its
 * governing dimension and its revision state, which is exactly the set of facts
 * a rider needs about the bike on screen. So they live here, on the drawing,
 * rather than in the header: they describe the specimen, not the app.
 *
 * Living inside the viewBox also means the whole cluster scales with the drawing
 * and can never wrap or collide at a narrow width — no breakpoints required.
 */
function TitleBlock({ name, source, travel, mechanism, status, statusLabel, stamp, viewH }: {
  name: string; source: string; travel: string; mechanism: string;
  status: 'ok' | 'warn' | 'bad'; statusLabel: string;
  stamp: { text: string; edited: boolean }; viewH: number;
}) {
  // Width is budgeted, not guessed: the name row has to seat the longest name
  // plus its source caption without ever reaching the stamp on the right.
  const x = 12;
  const w = 480;
  const h = 64;
  const y = viewH - h - 12;
  const c1 = x + 196; // mechanism | travel
  const c2 = x + 306; // travel | state
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} className="titleblock" rx={3} />
      <line x1={x} y1={y + 23} x2={x + w} y2={y + 23} className="titleblock" />
      <line x1={c1} y1={y + 23} x2={c1} y2={y + h} className="titleblock" />
      <line x1={c2} y1={y + 23} x2={c2} y2={y + h} className="titleblock" />

      <text x={x + 10} y={y + 16} className="titleblock-val">
        {fit(name, 34)}
        <tspan className="titleblock-source"> · {source}</tspan>
      </text>
      {/* Revision stamp: quiet when the design matches what was loaded, amber
          the moment it drifts. The one loud thing in an otherwise hairline block. */}
      <text
        x={x + w - 10}
        y={y + 16}
        textAnchor="end"
        className={`titleblock-stamp ${stamp.edited ? 'edited' : ''}`}
      >
        {stamp.text}
      </text>

      <text x={x + 10} y={y + 39} className="titleblock-key">MECHANISM</text>
      <text x={x + 10} y={y + 55} className="titleblock-val">{mechanism}</text>
      <text x={c1 + 10} y={y + 39} className="titleblock-key">TRAVEL</text>
      <text x={c1 + 10} y={y + 55} className="titleblock-val">{travel}</text>

      <g>
        <title>{`${statusLabel}. ${STATUS_HINT[status]}`}</title>
        <rect x={c2} y={y + 23} width={x + w - c2} height={h - 23} fill="transparent" />
        <text x={c2 + 10} y={y + 39} className="titleblock-key">STATE</text>
        <circle cx={c2 + 15} cy={y + 50} r={4} className={`tb-led ${status}`} />
        <text x={c2 + 26} y={y + 55} className="titleblock-val">{statusLabel}</text>
      </g>
    </g>
  );
}

/**
 * The drawing's key. Colour alone can't carry meaning, so each row pairs the
 * actual glyph used on the canvas with plain words. Kept to the drafting
 * register: a hairline box, mono type, no fills louder than the drawing.
 */
function Legend({ buildMode, showIC, showAxlePath, viewW, viewH }: {
  buildMode: boolean; showIC: boolean; showAxlePath: boolean; viewW: number; viewH: number;
}) {
  const rows: { kind: string; label: string }[] = [
    { kind: 'fixed', label: 'Bolted to frame' },
    { kind: 'free', label: 'Moves with travel' },
  ];
  // In Build mode the role badges already name the parts, so the key stays at
  // the one thing badges don't say: which pivots are pinned to the frame.
  if (!buildMode) {
    rows.push({ kind: 'link', label: 'Swingarm links' });
    rows.push({ kind: 'shock', label: 'Shock' });
    if (showAxlePath) rows.push({ kind: 'axle', label: 'Axle path' });
    if (showIC) rows.push({ kind: 'ic', label: 'Instant centre' });
  }

  const w = 190;
  const head = 20;
  const rowH = 20;
  const h = head + rows.length * rowH + 10;
  const x = viewW - w - 12;
  const y = viewH - h - 12;
  const gx = x + 21;
  const tx = x + 40;

  return (
    <g className="legend" aria-hidden="true">
      <rect x={x} y={y} width={w} height={h} className="titleblock" rx={3} />
      <line x1={x} y1={y + head} x2={x + w} y2={y + head} className="titleblock" />
      <text x={x + 11} y={y + 14} className="titleblock-key">KEY</text>
      {rows.map((r, i) => {
        const cy = y + head + 14 + i * rowH;
        return (
          <g key={r.kind}>
            {r.kind === 'fixed' && <path d={hexPath(gx, cy, 7)} className="pivot pivot-fixed" />}
            {r.kind === 'free' && <circle cx={gx} cy={cy} r={6} className="pivot pivot-free" />}
            {r.kind === 'link' && <line x1={gx - 9} y1={cy} x2={gx + 9} y2={cy} className="legend-link" />}
            {r.kind === 'shock' && (
              <polyline
                points={`${gx - 10},${cy} ${gx - 6},${cy} ${gx - 4},${cy - 5} ${gx},${cy + 5} ${gx + 4},${cy - 5} ${gx + 6},${cy} ${gx + 10},${cy}`}
                className="legend-shock"
              />
            )}
            {r.kind === 'axle' && <line x1={gx - 10} y1={cy} x2={gx + 10} y2={cy} className="legend-axle" />}
            {r.kind === 'ic' && (
              <g className="legend-ic">
                <line x1={gx - 6} y1={cy - 6} x2={gx + 6} y2={cy + 6} />
                <line x1={gx - 6} y1={cy + 6} x2={gx + 6} y2={cy - 6} />
              </g>
            )}
            <text x={tx} y={cy + 4} className="legend-label">{r.label}</text>
          </g>
        );
      })}
    </g>
  );
}

function Shock({ a, b, valid }: { a: XY; b: XY; valid: boolean }) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;
  const coils = 6;
  const bodyStart = 0.28;
  const bodyEnd = 0.72;
  const amp = 7;
  const pts: string[] = [];
  for (let i = 0; i <= coils; i++) {
    const t = bodyStart + (i / coils) * (bodyEnd - bodyStart);
    const side = i % 2 === 0 ? 1 : -1;
    const px = a.x + ux * len * t + nx * amp * side;
    const py = a.y + uy * len * t + ny * amp * side;
    pts.push(`${px.toFixed(1)},${py.toFixed(1)}`);
  }
  return (
    <g className={`shock ${valid ? '' : 'shock-invalid'}`}>
      <line x1={a.x} y1={a.y} x2={a.x + ux * len * bodyStart} y2={a.y + uy * len * bodyStart} className="shock-rod" />
      <polyline points={pts.join(' ')} className="shock-coil" />
      <line x1={a.x + ux * len * bodyEnd} y1={a.y + uy * len * bodyEnd} x2={b.x} y2={b.y} className="shock-rod" />
    </g>
  );
}
