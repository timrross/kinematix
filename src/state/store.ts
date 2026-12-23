/**
 * Application state (Zustand). Holds the editable design plus UI state — including
 * the two app modes:
 *   - **Tune**: drag pivots, animate, read metrics (the original app).
 *   - **Build**: a topology editor — add/remove pivots and links, assign roles,
 *     and trace over a bike photo.
 *
 * Every design mutation flows through the private `commit()` helper, which keeps
 * undo history, re-derives the shock's home length, and persists only when the
 * design is complete enough to reload. Derived kinematics (sweep/metrics) live in
 * useDerived so they recompute only when the design identity changes.
 *
 * Recovery rules, all in one place:
 *  - EVERY model change is undoable, including whole-design replacement
 *    ("New", a preset, a file). ⌘Z always gets the previous state back.
 *  - Continuous controls produce one undo entry per gesture, not one per pixel:
 *    pivot drags hang off the `dragging` flag, sliders and number fields off the
 *    time-based run in `pushHistory`.
 *  - Undo keeps the selection when the pivot survives, because undo-then-retry
 *    is the commonest recovery loop.
 *  - A share link never overwrites the rider's saved session until they've
 *    actually touched the design it brought in.
 *  - Undo restores the photo placement, the provenance and the comparison along
 *    with the design, because those change together.
 *
 * View rule: the drawing never refits itself in response to an edit. If it did,
 * the ground would move under the pointer mid-drag. It refits only when a
 * different thing is on screen or the rider asks (see `viewEpoch`).
 */

import { create } from 'zustand';
import {
  cloneDesign, getPoint, markKnown, type Design, type KnownInput,
} from '../kinematics/model';
import { defaultDesign, PRESETS } from '../kinematics/presets';
import {
  addPoint, removePoint, addLink, removeLink, setFixed, setAxle, setBb,
  setShockEnd, recomputeEyeToEye, isComplete, moveAxle,
} from '../kinematics/topology';
import type { XY } from '../kinematics/solver';
import {
  placeByTwoPoints, traceToWorld, worldToTrace, type TracePlacement,
} from '../geometry/trace';
import { loadCompare, saveCompare, saveLast } from '../persistence/serialize';
import { savePhoto } from '../persistence/photoStore';

export type MetricKey =
  | 'leverage'
  | 'axlePath'
  | 'antiSquat'
  | 'antiRise'
  | 'kickback';

export type Mode = 'tune' | 'build';
export type Tool = 'select' | 'add' | 'link' | 'delete';

/** What the drawing is framed on: the suspension, the whole bike, or a photo. */
export type Framing = 'rear' | 'bike' | 'photo';

/** Where the design on screen came from — so the UI can say so out loud. */
export type DesignOriginKind =
  | 'default'   // the factory design the app boots with
  | 'restored'  // auto-restored from this browser's last session
  | 'share'     // opened from a share link
  | 'preset'    // picked from the examples list
  | 'file'      // loaded from a .json file
  | 'trace'     // being traced from a photo
  | 'new';      // started from scratch

export interface DesignOrigin {
  kind: DesignOriginKind;
  /** What to show the rider, e.g. "Horst-link four-bar". */
  label: string;
}

/** A bike photo used as a tracing aid. Kept in this browser, never shared. */
export interface TraceImage extends TracePlacement {
  src: string;
  imgW: number;
  imgH: number;
  opacity: number;
  /** The photo pixels the two axles were clicked at. Absent until scaled. */
  axles?: { rear: XY; front: XY };
}

/** The guided trace: pick a layout, set the scale, place pivots, sanity-check. */
export interface TraceGuide {
  stage: 'layout' | 'scale' | 'place' | 'check';
  /** The pivot being placed (stage "place"). */
  current: string | null;
  placed: string[];
  /** Published figures to check the trace against, mm. */
  published: { travel?: number; chainstay?: number };
}

export type Toast = { text: string; kind: 'ok' | 'error' };

interface Snapshot {
  design: Design;
  origin: DesignOrigin;
  trace: TraceImage | null;
  compareTo: Design;
  baseline: string;
  guide: TraceGuide | null;
}

const HISTORY_CAP = 50;
export const ZOOM_MIN = 0.25;
export const ZOOM_MAX = 16;
const clampZoom = (z: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));

interface AppState {
  design: Design;
  selectedId: string | null;
  snap: boolean;
  gridSize: number;
  playing: boolean;
  animPos: number;
  activeMetric: MetricKey;
  showInstantCentre: boolean;
  dragging: boolean;

  // --- view ---
  /** Zoom multiplier on top of the fit (1 = the framed thing fills the view). */
  zoom: number;
  /** Pan offset in screen px, applied after zoom (0,0 = centred fit). */
  pan: XY;
  framing: Framing;
  /** Bumped when the drawing should refit. Edits never bump it. */
  viewEpoch: number;

  // --- build mode ---
  mode: Mode;
  tool: Tool;
  /** First pivot picked while drawing a link (the rubber-band anchor). */
  linkAnchor: string | null;
  /** Transient message (e.g. why a delete was refused). */
  notice: string | null;
  past: Snapshot[];
  future: Snapshot[];

  // --- session provenance ---
  origin: DesignOrigin;
  /** True once the design differs from the version that was loaded/saved. */
  dirty: boolean;
  toast: Toast | null;

  // --- before / after ---
  /** The design the curves are ghosted against. */
  compareTo: Design;
  compareOn: boolean;

  // --- photo tracing ---
  trace: TraceImage | null;
  showPhoto: boolean;
  magnifier: boolean;
  calibrating: boolean;
  /** Photo pixel of the rear axle, once clicked. */
  calibrationFirst: XY | null;
  guide: TraceGuide | null;

  /**
   * Replace the whole design. Undoable, so a mis-click on "New" costs one ⌘Z.
   * The exception is `restore`, the mount-time reload of the last session: that
   * IS the starting point, so there is nothing behind it. `share` holds back
   * autosave until the rider edits the design.
   */
  setDesign: (d: Design, opts: { origin: DesignOrigin; restore?: boolean; share?: boolean }) => void;
  /** Move a pivot. The rear axle only slides along the ground (see moveAxle). */
  updatePoint: (id: string, x: number, y: number) => void;
  setShockStroke: (stroke: number) => void;
  setMetricInputs: (patch: Partial<Design['metrics']>) => void;
  renameDesign: (name: string) => void;
  renamePoint: (id: string, name: string) => void;

  // ui
  selectPoint: (id: string | null) => void;
  setSnap: (on: boolean) => void;
  setGridSize: (mm: number) => void;
  setPlaying: (p: boolean) => void;
  setAnimPos: (t: number) => void;
  setActiveMetric: (m: MetricKey) => void;
  setShowInstantCentre: (s: boolean) => void;
  setDragging: (d: boolean) => void;
  zoomBy: (factor: number) => void;
  /** Set zoom and pan together, for gestures about a focal point. */
  setView: (zoom: number, pan: XY) => void;
  frameOn: (f: Framing) => void;
  showToast: (text: string, kind?: Toast['kind']) => void;
  clearToast: () => void;
  setCompareOn: (on: boolean) => void;
  /** Compare against the design as it is right now. */
  compareFromHere: () => void;

  // build mode
  setMode: (m: Mode) => void;
  setTool: (t: Tool) => void;
  setLinkAnchor: (id: string | null) => void;
  setNotice: (n: string | null) => void;
  /** The rider has written the design out to a file — it's no longer "edited". */
  markSaved: () => void;
  undo: () => void;
  redo: () => void;
  addPivot: (x: number, y: number) => void;
  removePivot: (id: string) => void;
  addLinkBetween: (a: string, b: string) => void;
  removeLinkById: (id: string) => void;
  togglePointFixed: (id: string) => void;
  assignAxle: (id: string) => void;
  assignBb: (id: string) => void;
  assignShockEnd: (which: 'frame' | 'link', id: string) => void;

  // tracing
  /** Bring in a photo and start the guided trace. */
  loadTraceImage: (src: string, imgW: number, imgH: number) => void;
  /** Reload the photo kept from last time, with no fuss and no undo entry. */
  restoreTrace: (t: TraceImage) => void;
  /** Swap in a mirrored copy of the photo (same size), and rescale from scratch. */
  replaceTraceSource: (src: string) => void;
  setTraceOpacity: (o: number) => void;
  setShowPhoto: (on: boolean) => void;
  setMagnifier: (on: boolean) => void;
  clearTrace: () => void;
  startCalibration: () => void;
  /** A click on the photo while scaling: rear axle first, then front axle. */
  addCalibrationClick: (world: XY) => void;
  cancelCalibration: () => void;
  chooseLayout: (presetId: string | null) => void;
  /** Put the current pivot here and move on to the next. */
  placePivot: (x: number, y: number) => void;
  goToPivot: (id: string) => void;
  skipPivot: () => void;
  setPublished: (p: TraceGuide['published']) => void;
  resumeGuide: () => void;
  finishGuide: () => void;
}

/**
 * Two edits from the same continuous control (a slider drag, typing into a
 * number field) that land within this window collapse into ONE undo entry —
 * the same job the `dragging` flag does for a pivot drag, for controls that
 * have no grab/release signal to hang it on.
 */
const RUN_MS = 700;

/** Was the page opened on a share link? Then the incoming design must not
 *  overwrite this browser's saved session until the rider engages with it. */
const openedFromShareLink =
  typeof location !== 'undefined' && location.hash.startsWith('#d=');

/** Pivots to place, easiest to find first. The axle is set by the scaling step. */
export function placementOrder(d: Design): string[] {
  const rank = (id: string, fixed: boolean) => (id === d.bbId ? 0 : fixed ? 1 : 2);
  return d.points
    .filter((p) => p.id !== d.axleId)
    .sort((a, b) => rank(a.id, a.fixed) - rank(b.id, b.fixed))
    .map((p) => p.id);
}

/** Where the model's two axles belong, given the rear axle's x. */
const axleWorld = (d: Design, rearX: number) => ({
  rear: { x: rearX, y: d.metrics.rearTyreRadius },
  front: { x: rearX - d.metrics.wheelbase, y: d.metrics.frontTyreRadius },
});

/**
 * Re-place the photo for the design's current wheel sizes and wheelbase. Pivots
 * traced on the old scale are carried along, so each stays on the bolt it marks.
 */
function rescale(d: Design, t: TraceImage, axles: { rear: XY; front: XY }): { design: Design; trace: TraceImage } | null {
  const w = axleWorld(d, getPoint(d, d.axleId).x);
  const placed = placeByTwoPoints(axles.rear, axles.front, w.rear, w.front);
  if (!placed) return null;
  const trace: TraceImage = { ...t, ...placed, axles };
  const design = cloneDesign(d);
  for (const p of design.points) {
    if (p.id === design.axleId) { p.y = w.rear.y; continue; }
    if (!t.axles) continue; // never scaled before, so nothing was traced on it
    const at = traceToWorld(trace, worldToTrace(t, p));
    p.x = Math.round(at.x * 10) / 10;
    p.y = Math.round(at.y * 10) / 10;
  }
  return { design: recomputeEyeToEye(design), trace };
}

export const useStore = create<AppState>((set, get) => {
  const initialDesign = defaultDesign();

  /** JSON of the design as it was last loaded or saved — the "clean" mark. */
  let baseline = JSON.stringify(initialDesign);
  /** While true, nothing is written to storage (see openedFromShareLink). */
  let holdPersist = openedFromShareLink;
  /** The continuous-edit run currently in progress, if any. */
  let runKey: string | null = null;
  let runAt = 0;
  /** What storage already holds, so unchanged parts aren't rewritten per pixel. */
  let savedCompare: Design | null = null;
  let savedTrace: TraceImage | null = null;

  /** Persist only designs that can actually be reloaded (validateDesign-clean). */
  const persist = () => {
    if (holdPersist) return; // a share link hasn't earned the rider's session yet
    const { design, compareTo, trace } = get();
    if (isComplete(design)) saveLast(design);
    if (compareTo !== savedCompare) { savedCompare = compareTo; saveCompare(compareTo); }
    if (trace !== savedTrace) { savedTrace = trace; savePhoto(trace); }
  };

  /** The rider has touched what's on screen, so it's now theirs to save. */
  const releaseHold = () => { holdPersist = false; };

  /** Set the design and re-derive whether it differs from the clean mark. */
  const applyDesign = (d: Design, extra: Partial<AppState> = {}) => {
    releaseHold();
    set({ design: d, dirty: JSON.stringify(d) !== baseline, ...extra });
    persist();
  };

  const snapshot = (): Snapshot => {
    const { design, origin, trace, compareTo, guide } = get();
    return { design, origin, trace, compareTo, baseline, guide };
  };

  /**
   * Snapshot the current design for undo. Pass a `key` naming a continuous
   * control (`'shock.stroke'`, `'point:axle'`) and rapid repeats from that same
   * control coalesce into a single entry; pass nothing for a discrete edit.
   */
  const pushHistory = (key: string | null = null) => {
    const now = Date.now();
    if (key !== null && key === runKey && now - runAt < RUN_MS) { runAt = now; return; }
    runKey = key;
    runAt = now;
    set({ past: [...get().past, snapshot()].slice(-HISTORY_CAP), future: [] });
  };

  /** End any continuous-edit run, so the next edit starts a fresh undo entry. */
  const endRun = () => { runKey = null; };

  /** Go to a snapshot. Refits only if a different bike or photo comes back. */
  const travelTo = (s: Snapshot, stacks: Pick<AppState, 'past' | 'future'>) => {
    endRun();
    const { selectedId, trace, viewEpoch, guide } = get();
    // Mid-trace, the guide steps back with the design, so an undone pivot is
    // the next one to place again. Once finished, undo doesn't reopen it.
    const back = guide && s.guide ? { ...s.guide, published: guide.published } : null;
    const scaling = back?.stage === 'scale';
    const swapped = s.baseline !== baseline || s.trace?.src !== trace?.src || scaling !== (guide?.stage === 'scale');
    baseline = s.baseline;
    const alive = (id: string) => s.design.points.some((p) => p.id === id);
    applyDesign(s.design, {
      ...stacks,
      origin: s.origin,
      compareTo: s.compareTo,
      trace: s.trace,
      // Keep the selection when the pivot survives: undo-then-retry is the
      // commonest recovery loop.
      selectedId: selectedId && alive(selectedId) ? selectedId : null,
      notice: null,
      linkAnchor: null,
      guide: back,
      calibrating: scaling,
      calibrationFirst: null,
      ...(swapped ? { zoom: 1, pan: { x: 0, y: 0 }, viewEpoch: viewEpoch + 1, ...(guide ? { framing: s.trace && !s.trace.axles ? 'photo' as const : 'rear' as const } : {}) } : {}),
    });
  };

  /** Apply a design mutation: snapshot for undo, re-derive eyeToEye, persist. */
  const commit = (next: Design, extra: Partial<AppState> = {}) => {
    endRun();
    pushHistory();
    applyDesign(recomputeEyeToEye(next), { notice: null, ...extra });
  };

  const refit = (framing: Framing): Partial<AppState> => ({
    framing, zoom: 1, pan: { x: 0, y: 0 }, viewEpoch: get().viewEpoch + 1,
  });

  const nextUnplaced = (d: Design, placed: string[], after: string | null): string | null => {
    const order = placementOrder(d);
    const from = after ? order.indexOf(after) + 1 : 0;
    const ring = [...order.slice(from), ...order.slice(0, from)];
    return ring.find((id) => id !== after && !placed.includes(id)) ?? null;
  };

  return {
    design: initialDesign,
    selectedId: null,
    snap: false,
    gridSize: 5,
    playing: false,
    animPos: 0,
    activeMetric: 'leverage',
    showInstantCentre: true,
    dragging: false,

    zoom: 1,
    pan: { x: 0, y: 0 },
    framing: 'rear',
    viewEpoch: 0,

    mode: 'tune',
    tool: 'select',
    linkAnchor: null,
    notice: null,
    past: [],
    future: [],

    origin: { kind: 'default', label: initialDesign.name },
    dirty: false,
    toast: null,

    compareTo: initialDesign,
    compareOn: true,

    trace: null,
    showPhoto: true,
    magnifier: true,
    calibrating: false,
    calibrationFirst: null,
    guide: null,

    setDesign: (d, { origin, restore = false, share = false }) => {
      endRun();
      const past = restore ? [] : [...get().past, snapshot()].slice(-HISTORY_CAP);
      baseline = JSON.stringify(d);
      const compareTo = (restore && loadCompare()) || d;
      if (restore) savedCompare = compareTo;
      holdPersist = share;
      set({
        design: d,
        dirty: false,
        selectedId: null,
        notice: null,
        past,
        future: [],
        origin,
        compareTo,
        animPos: 0,
        playing: false,
        linkAnchor: null,
        // The photo belonged to the outgoing design. Undo brings it back.
        trace: null,
        guide: null,
        calibrating: false,
        calibrationFirst: null,
        ...refit(get().framing === 'photo' ? 'rear' : get().framing),
      });
      if (!restore) persist();
    },

    updatePoint: (id, x, y) => {
      const { design: cur, trace, mode, dragging } = get();
      if (!cur.points.some((p) => p.id === id)) return;
      let next: Design;
      const extra: Partial<AppState> = {};
      if (id === cur.axleId) {
        next = moveAxle(cur, x);
        next.metrics = markKnown(next.metrics, ['wheelbase']);
        if (trace?.axles && mode === 'build') {
          // The rider is correcting where the axle is on the photo.
          const rear = worldToTrace(trace, getPoint(next, id));
          extra.trace = { ...trace, axles: { ...trace.axles, rear } };
        }
      } else {
        next = cloneDesign(cur);
        const p = getPoint(next, id);
        p.x = x;
        p.y = y;
      }
      // One undo entry per drag (captured on grab start); typing coordinates or
      // nudging coalesces into one entry per pivot.
      if (!dragging) pushHistory(`point:${id}`);
      applyDesign(recomputeEyeToEye(next), extra);
    },

    setShockStroke: (stroke) => {
      pushHistory('shock.stroke');
      const d = cloneDesign(get().design);
      d.shock.stroke = Math.max(5, Math.round(stroke * 2) / 2); // shocks come in 0.5 mm steps
      applyDesign(d);
    },

    setMetricInputs: (patch) => {
      // Coalesce per field, so holding a spinner or typing "1250" is one entry.
      pushHistory(`metrics:${Object.keys(patch).sort().join(',')}`);
      const { design, trace, mode } = get();
      let d = cloneDesign(design);
      d.metrics = markKnown({ ...d.metrics, ...patch }, Object.keys(patch) as KnownInput[]);
      const extra: Partial<AppState> = {};
      const resized = patch.wheelbase !== undefined
        || patch.rearTyreRadius !== undefined || patch.frontTyreRadius !== undefined;
      const scaled = resized && mode === 'build' && trace?.axles ? rescale(d, trace, trace.axles) : null;
      if (scaled) {
        d = scaled.design;
        extra.trace = scaled.trace;
      } else if (patch.rearTyreRadius !== undefined) {
        // The rear axle sits one tyre radius up, so a wheel change re-grounds it.
        getPoint(d, d.axleId).y = d.metrics.rearTyreRadius;
      }
      applyDesign(recomputeEyeToEye(d), extra);
    },

    renameDesign: (name) => {
      const clean = name.trim().slice(0, 80);
      if (!clean || clean === get().design.name) return;
      pushHistory('name');
      applyDesign({ ...cloneDesign(get().design), name: clean });
    },
    renamePoint: (id, name) => {
      const clean = name.trim().slice(0, 40);
      const p = get().design.points.find((q) => q.id === id);
      if (!p || !clean || clean === p.name) return;
      pushHistory(`name:${id}`);
      const d = cloneDesign(get().design);
      getPoint(d, id).name = clean;
      applyDesign(d);
    },

    selectPoint: (id) => set({ selectedId: id }),
    setSnap: (on) => set({ snap: on }),
    setGridSize: (mm) => set({ gridSize: Math.max(0.5, mm) }),
    setPlaying: (p) => set({ playing: p }),
    setAnimPos: (t) => set({ animPos: Math.min(1, Math.max(0, t)) }),
    setActiveMetric: (m) => set({ activeMetric: m }),
    setShowInstantCentre: (s) => set({ showInstantCentre: s }),
    zoomBy: (factor) => set((s) => {
      const zoom = clampZoom(s.zoom * factor);
      const k = zoom / s.zoom; // scale pan too so the view-centre point stays put
      return { zoom, pan: { x: s.pan.x * k, y: s.pan.y * k } };
    }),
    setView: (zoom, pan) => set({ zoom: clampZoom(zoom), pan }),
    frameOn: (f) => set(refit(f)),
    setDragging: (d) => {
      // Snapshot the pre-drag design once, so a whole drag is a single undo.
      if (d && !get().dragging) {
        endRun();
        pushHistory();
      }
      set({ dragging: d });
    },
    showToast: (text, kind = 'ok') => set({ toast: { text, kind } }),
    clearToast: () => set({ toast: null }),
    setCompareOn: (on) => set({ compareOn: on }),
    compareFromHere: () => {
      set({ compareTo: get().design });
      persist();
    },

    // --- build mode ---
    setMode: (m) => set({
      mode: m, tool: 'select', linkAnchor: null, notice: null, playing: false, animPos: 0,
      calibrating: m === 'build' && get().guide?.stage === 'scale', calibrationFirst: null,
    }),
    setTool: (t) => set({ tool: t, linkAnchor: null, notice: null, calibrating: false, calibrationFirst: null }),
    setLinkAnchor: (id) => set({ linkAnchor: id }),
    setNotice: (n) => set({ notice: n }),
    markSaved: () => {
      baseline = JSON.stringify(get().design);
      set({ dirty: false });
    },

    undo: () => {
      const { past, future } = get();
      if (!past.length) return;
      travelTo(past[past.length - 1], { past: past.slice(0, -1), future: [snapshot(), ...future] });
    },
    redo: () => {
      const { past, future } = get();
      if (!future.length) return;
      travelTo(future[0], { past: [...past, snapshot()], future: future.slice(1) });
    },

    addPivot: (x, y) => {
      const { design, id } = addPoint(get().design, x, y);
      commit(design, { selectedId: id });
    },
    removePivot: (id) => {
      const r = removePoint(get().design, id);
      if (!r.ok) { set({ notice: r.reason ?? 'Cannot delete that point.' }); return; }
      commit(r.design, get().selectedId === id ? { selectedId: null } : {});
    },
    addLinkBetween: (a, b) => {
      const r = addLink(get().design, a, b);
      if (!r.ok) { set({ notice: r.reason ?? 'Cannot link those pivots.', linkAnchor: null }); return; }
      commit(r.design, { linkAnchor: null });
    },
    removeLinkById: (id) => commit(removeLink(get().design, id)),
    togglePointFixed: (id) => {
      const p = get().design.points.find((pt) => pt.id === id);
      if (!p) return;
      commit(setFixed(get().design, id, !p.fixed));
    },
    assignAxle: (id) => commit(setAxle(get().design, id)),
    assignBb: (id) => commit(setBb(get().design, id)),
    assignShockEnd: (which, id) => {
      const r = setShockEnd(get().design, which, id);
      if (!r.ok) { set({ notice: r.reason ?? 'Cannot assign the shock there.' }); return; }
      commit(r.design);
    },

    // --- tracing ---
    loadTraceImage: (src, imgW, imgH) => {
      endRun();
      pushHistory();
      // A first guess only: roughly bike-sized, wheels on the ground. The
      // scaling step replaces all of it.
      const { design } = get();
      const scale = (design.metrics.wheelbase * 1.5) / imgW;
      const midX = getPoint(design, design.axleId).x - design.metrics.wheelbase / 2;
      applyDesign(design, {
        trace: {
          src, imgW, imgH, scale, rotation: 0,
          originX: midX + (imgW * scale) / 2, originY: imgH * scale, opacity: 0.9,
        },
        showPhoto: true,
        mode: 'build',
        tool: 'select',
        playing: false,
        animPos: 0,
        selectedId: null,
        notice: null,
        calibrating: false,
        calibrationFirst: null,
        guide: { stage: 'layout', current: null, placed: [], published: {} },
        ...refit('photo'),
      });
    },
    restoreTrace: (t) => {
      savedTrace = t;
      set({ trace: t, viewEpoch: get().viewEpoch + 1 });
    },
    replaceTraceSource: (src) => {
      const t = get().trace;
      if (!t) return;
      endRun();
      pushHistory();
      const { axles: _old, ...rest } = t;
      applyDesign(get().design, { trace: { ...rest, src, rotation: 0 }, calibrationFirst: null, notice: null });
    },
    setTraceOpacity: (o) => {
      const t = get().trace;
      if (!t) return;
      set({ trace: { ...t, opacity: Math.min(1, Math.max(0.1, o)) } });
      persist();
    },
    setShowPhoto: (on) => set({ showPhoto: on }),
    setMagnifier: (on) => set({ magnifier: on }),
    clearTrace: () => {
      endRun();
      pushHistory();
      applyDesign(get().design, { trace: null, calibrating: false, calibrationFirst: null, guide: null, ...refit('rear') });
    },

    startCalibration: () => {
      const g = get().guide;
      set({
        calibrating: true, calibrationFirst: null, tool: 'select', selectedId: null, notice: null, showPhoto: true,
        guide: g ? { ...g, stage: 'scale' } : null,
        ...refit('photo'),
      });
    },
    addCalibrationClick: (world) => {
      const { calibrating, calibrationFirst, trace, design, guide } = get();
      if (!calibrating || !trace) return;
      const px = worldToTrace(trace, world);
      if (!calibrationFirst) { set({ calibrationFirst: px, notice: null }); return; }
      if (px.x <= calibrationFirst.x) {
        set({ calibrationFirst: null, notice: 'The front wheel should be on the right. If the bike faces left, use Flip photo, then click the rear axle again.' });
        return;
      }
      const done = rescale(design, trace, { rear: calibrationFirst, front: px });
      if (!done) {
        set({ calibrationFirst: null, notice: 'Those two clicks were almost on top of each other. Click the rear axle again.' });
        return;
      }
      const current = guide ? nextUnplaced(design, guide.placed, null) : null;
      commit(done.design, {
        trace: done.trace,
        calibrating: false,
        calibrationFirst: null,
        guide: guide ? { ...guide, stage: current ? 'place' : 'check', current } : null,
        selectedId: null,
        ...refit('rear'),
      });
    },
    cancelCalibration: () => set({
      calibrating: false, calibrationFirst: null, notice: null, guide: null,
      ...refit(get().trace?.axles ? 'rear' : 'photo'),
    }),

    chooseLayout: (presetId) => {
      const { guide, design } = get();
      if (!guide) return;
      const preset = PRESETS.find((p) => p.id === presetId);
      const next: Partial<AppState> = {
        guide: { ...guide, stage: 'scale', placed: [], current: null },
        calibrating: true,
        calibrationFirst: null,
      };
      if (!preset) { set(next); return; }
      const { note: _note, ...d } = preset.build();
      const { rearTyreRadius, frontTyreRadius, wheelbase } = design.metrics;
      d.metrics = { ...d.metrics, rearTyreRadius, frontTyreRadius, wheelbase, known: undefined };
      delete d.metrics.known;
      d.name = 'Traced bike';
      getPoint(d, d.axleId).y = rearTyreRadius;
      commit(d, { ...next, origin: { kind: 'trace', label: preset.label }, compareTo: recomputeEyeToEye(d) });
    },
    placePivot: (x, y) => {
      const { guide, design } = get();
      if (!guide?.current) return;
      const id = guide.current;
      const placed = guide.placed.includes(id) ? guide.placed : [...guide.placed, id];
      const current = nextUnplaced(design, placed, id);
      const d = cloneDesign(design);
      Object.assign(getPoint(d, id), { x, y });
      commit(d, { selectedId: id, guide: { ...guide, placed, current, stage: current ? 'place' : 'check' } });
    },
    goToPivot: (id) => {
      const g = get().guide;
      if (g) set({ guide: { ...g, stage: 'place', current: id }, selectedId: null });
    },
    skipPivot: () => {
      const { guide, design } = get();
      if (!guide) return;
      const current = nextUnplaced(design, guide.placed, guide.current);
      set({ guide: { ...guide, current, stage: current ? 'place' : 'check' }, selectedId: null });
    },
    setPublished: (p) => {
      const g = get().guide;
      if (g) set({ guide: { ...g, published: { ...g.published, ...p } } });
    },
    resumeGuide: () => {
      const { design, trace } = get();
      if (!trace) return;
      if (!trace.axles) {
        set({ guide: { stage: 'layout', current: null, placed: [], published: {} }, ...refit('photo') });
        return;
      }
      set({ guide: { stage: 'check', current: null, placed: placementOrder(design), published: {} } });
    },
    finishGuide: () => {
      set({ guide: null, mode: 'tune', tool: 'select', selectedId: null, compareTo: get().design });
      persist();
    },
  };
});
