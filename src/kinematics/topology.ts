/**
 * Pure topology editing: add/remove pivots and links, assign roles, and keep the
 * shock's home length consistent. Every function returns a NEW design (deep
 * cloned) and never mutates its input — the store and undo history rely on that.
 * Guarded operations return a small result object so the UI can explain refusals.
 *
 * Zero React, zero store imports — same purity contract as model.ts / presets.ts.
 */

import { cloneDesign, distance, getPoint, type Design } from './model';

export interface TopoResult {
  design: Design;
  ok: boolean;
  reason?: string;
}

export interface AddPointResult {
  design: Design;
  id: string;
}

// --- queries ---------------------------------------------------------------

/**
 * Mobility (Grübler/Kutzbach for this planar, pin-jointed model): each free
 * point is 2 unknowns, each rigid link removes 1, and the shock removes 1. Zero
 * means a properly driven 1-DOF mechanism. This is a cheap integer, so the live
 * "degrees of freedom" badge can use it without running the solver.
 */
export function computeMobility(d: Design): number {
  const free = d.points.reduce((n, p) => (p.fixed ? n : n + 1), 0);
  return 2 * free - (d.links.length + 1);
}

/**
 * Whether a design is referentially sound enough to persist / reload (mirrors
 * what validateDesign requires). Does NOT require mobility 0 — an
 * under-constrained but well-formed work-in-progress is still worth keeping.
 */
export function isComplete(d: Design): boolean {
  if (d.points.length < 2) return false;
  const ids = new Set(d.points.map((p) => p.id));
  if (ids.size !== d.points.length) return false;
  for (const l of d.links) if (!ids.has(l.a) || !ids.has(l.b)) return false;
  if (!ids.has(d.shock.frame) || !ids.has(d.shock.link)) return false;
  if (d.shock.frame === d.shock.link) return false;
  if (!ids.has(d.axleId) || !ids.has(d.bbId)) return false;
  return d.shock.stroke > 0;
}

function linkExists(d: Design, a: string, b: string): boolean {
  return d.links.some((l) => (l.a === a && l.b === b) || (l.a === b && l.b === a));
}

function nextNumberedId(existing: Set<string>, prefix: string): { id: string; n: number } {
  let n = 1;
  while (existing.has(`${prefix}-${n}`)) n++;
  return { id: `${prefix}-${n}`, n };
}

// --- the shock's home length ------------------------------------------------

/**
 * The drawn geometry is the fully-extended (home) configuration, so the shock's
 * eye-to-eye length must equal the current distance between its mount points.
 * This is the single source of truth — presets.finalize and the store both call
 * it, so the home configuration can never drift out of sync with the geometry.
 */
export function recomputeEyeToEye(d: Design): Design {
  const eyeToEye = distance(getPoint(d, d.shock.frame), getPoint(d, d.shock.link));
  return { ...d, shock: { ...d.shock, eyeToEye } };
}

// --- mutations -------------------------------------------------------------

export function addPoint(
  d: Design,
  x: number,
  y: number,
  opts?: { name?: string; fixed?: boolean },
): AddPointResult {
  const out = cloneDesign(d);
  const { id, n } = nextNumberedId(new Set(out.points.map((p) => p.id)), 'p');
  out.points.push({
    id,
    name: opts?.name ?? `Pivot ${n}`,
    x,
    y,
    fixed: opts?.fixed ?? false,
  });
  return { design: out, id };
}

/**
 * Remove a point and every link touching it. Refuses if the point currently
 * fills a role (axle / bottom bracket / shock mount) — reassign the role first.
 */
export function removePoint(d: Design, id: string): TopoResult {
  if (id === d.axleId) return { design: d, ok: false, reason: 'That pivot is the rear axle — give the rear-axle job to another pivot first.' };
  if (id === d.bbId) return { design: d, ok: false, reason: 'That pivot is the bottom bracket — give that job to another pivot first.' };
  if (id === d.shock.frame || id === d.shock.link) {
    return { design: d, ok: false, reason: 'The shock bolts to that pivot — move that end of the shock somewhere else first.' };
  }
  if (!d.points.some((p) => p.id === id)) return { design: d, ok: false, reason: 'That pivot is no longer there.' };

  const out = cloneDesign(d);
  out.points = out.points.filter((p) => p.id !== id);
  out.links = out.links.filter((l) => l.a !== id && l.b !== id);
  return { design: out, ok: true };
}

export function addLink(d: Design, a: string, b: string): TopoResult {
  if (a === b) return { design: d, ok: false, reason: 'A bar has to join two different pivots.' };
  if (!d.points.some((p) => p.id === a) || !d.points.some((p) => p.id === b)) {
    return { design: d, ok: false, reason: 'One of those pivots is no longer there.' };
  }
  if (linkExists(d, a, b)) return { design: d, ok: false, reason: 'Those two pivots are already joined by a bar.' };

  const out = cloneDesign(d);
  const { id } = nextNumberedId(new Set(out.links.map((l) => l.id)), 'l');
  out.links.push({ id, a, b });
  return { design: out, ok: true };
}

export function removeLink(d: Design, id: string): Design {
  const out = cloneDesign(d);
  out.links = out.links.filter((l) => l.id !== id);
  return out;
}

export function setFixed(d: Design, id: string, fixed: boolean): Design {
  const out = cloneDesign(d);
  const p = out.points.find((pt) => pt.id === id);
  if (p) p.fixed = fixed;
  return out;
}

/**
 * Hand the rear-axle job to another pivot. The wheel comes with it, so the pivot
 * drops to axle height, and the wheelbase absorbs the move: the front wheel
 * stays where it is.
 */
export function setAxle(d: Design, id: string): Design {
  const next = d.points.find((p) => p.id === id);
  if (!next) return d;
  const out = moveAxle({ ...cloneDesign(d), axleId: id }, next.x, getPoint(d, d.axleId).x);
  getPoint(out, id).y = out.metrics.rearTyreRadius;
  return out;
}

/**
 * Slide the rear axle to `x`. The rear wheel stays on the ground and the front
 * wheel stays put, so what changes is the wheelbase (and the chainstay).
 */
export function moveAxle(d: Design, x: number, fromX = getPoint(d, d.axleId).x): Design {
  const out = cloneDesign(d);
  const a = getPoint(out, out.axleId);
  a.x = x;
  const wheelbase = Math.max(1, Math.round((out.metrics.wheelbase + x - fromX) * 100) / 100);
  out.metrics = { ...out.metrics, wheelbase };
  return out;
}

export function setBb(d: Design, id: string): Design {
  return { ...cloneDesign(d), bbId: id };
}

/** Reassign a shock endpoint; rejects making both ends the same point. */
export function setShockEnd(d: Design, which: 'frame' | 'link', id: string): TopoResult {
  const other = which === 'frame' ? d.shock.link : d.shock.frame;
  if (id === other) return { design: d, ok: false, reason: 'The shock needs a different pivot at each end.' };
  if (!d.points.some((p) => p.id === id)) return { design: d, ok: false, reason: 'That pivot is no longer there.' };
  const out = cloneDesign(d);
  out.shock = { ...out.shock, [which]: id };
  return { design: recomputeEyeToEye(out), ok: true };
}
