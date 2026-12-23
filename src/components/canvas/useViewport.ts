/**
 * Owns the mapping between millimetres and screen pixels. The SVG's viewBox is
 * its own size in CSS pixels, so text, markers and touch targets are the size
 * they say they are on every screen.
 *
 * The fit is taken once per `viewEpoch` and then left alone. Refitting on every
 * edit would slide the drawing under the pointer mid-drag.
 */

import { useCallback, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { XY } from '../../kinematics/solver';
import type { Design } from '../../kinematics/model';
import type { Metrics } from '../../kinematics/metrics';
import type { Framing, TraceImage } from '../../state/store';
import { traceToWorld } from '../../geometry/trace';
import { fitTransform, unionBounds, type Bounds, type Transform } from '../../geometry/transform';

export function framingBounds(framing: Framing, design: Design, metrics: Metrics | null, trace: TraceImage | null): Bounds {
  if (framing === 'photo' && trace) {
    const { imgW: w, imgH: h } = trace;
    return unionBounds([[0, 0], [w, 0], [0, h], [w, h]].map(([x, y]) => traceToWorld(trace, { x, y })));
  }
  const m = design.metrics;
  const axle = design.points.find((p) => p.id === design.axleId) ?? { x: 0, y: 0 };
  const pts: XY[] = design.points.map((p) => ({ x: p.x, y: p.y }));
  if (metrics) for (const a of metrics.axlePath) pts.push({ x: axle.x + a.rearward, y: axle.y + a.vertical });
  if (framing === 'rear') return unionBounds(pts, 60);
  const fx = axle.x - m.wheelbase;
  pts.push(
    { x: axle.x + m.rearTyreRadius, y: 0 }, { x: axle.x, y: axle.y + m.rearTyreRadius },
    { x: fx - m.frontTyreRadius, y: 0 }, { x: fx, y: 2 * m.frontTyreRadius },
  );
  return unionBounds(pts, 40);
}

export function useViewport(ref: RefObject<SVGSVGElement>, args: {
  framing: Framing; viewEpoch: number; zoom: number; pan: XY;
  design: Design; metrics: Metrics | null; trace: TraceImage | null;
}) {
  const [size, setSize] = useState({ w: 860, h: 560 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        setSize((s) => (s.w === r.width && s.h === r.height ? s : { w: r.width, h: r.height }));
      }
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);

  const { framing, viewEpoch, zoom, pan } = args;
  const latest = useRef(args);
  latest.current = args;
  const bounds = useMemo(() => {
    const { design, metrics, trace } = latest.current;
    return framingBounds(framing, design, metrics, trace);
    // Deliberately not keyed on the design: see the note at the top.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [framing, viewEpoch]);

  const transform: Transform = useMemo(() => {
    const base = fitTransform(bounds, size.w, size.h, 0.05);
    const cx = size.w / 2;
    const cy = size.h / 2;
    return {
      ...base,
      scale: base.scale * zoom,
      offsetX: cx + (base.offsetX - cx) * zoom + pan.x,
      offsetY: cy + (base.offsetY - cy) * zoom + pan.y,
    };
  }, [bounds, size, zoom, pan]);

  /** Zoom to `z1`, keeping whatever was at `from` under `to`. */
  const zoomAbout = useCallback((z0: number, pan0: XY, z1: number, from: XY, to: XY): XY => {
    const cx = size.w / 2;
    const cy = size.h / 2;
    const k = z1 / z0;
    return { x: to.x - cx - (from.x - cx - pan0.x) * k, y: to.y - cy - (from.y - cy - pan0.y) * k };
  }, [size]);

  const toView = useCallback((e: { clientX: number; clientY: number }): XY => {
    const r = ref.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }, [ref]);

  return { size, transform, zoomAbout, toView };
}
