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
 */

import { create } from 'zustand';
import { cloneDesign, type Design } from '../kinematics/model';
import { defaultDesign } from '../kinematics/presets';
import {
  addPoint, removePoint, addLink, removeLink, setFixed, setAxle, setBb,
  setShockEnd, recomputeEyeToEye, isComplete, calibrateScale,
} from '../kinematics/topology';
import type { XY } from '../kinematics/solver';
import { saveLast } from '../persistence/serialize';

export type MetricKey =
  | 'leverage'
  | 'axlePath'
  | 'antiSquat'
  | 'antiRise'
  | 'kickback';

export type Mode = 'tune' | 'build';
export type Tool = 'select' | 'add' | 'link' | 'delete';

/** Where the design on screen came from — so the UI can say so out loud. */
export type DesignOriginKind =
  | 'default'   // the factory design the app boots with
  | 'restored'  // auto-restored from this browser's last session
  | 'share'     // opened from a share link
  | 'preset'    // picked from the examples list
  | 'file'      // loaded from a .json file
  | 'new';      // started from scratch

export interface DesignOrigin {
  kind: DesignOriginKind;
  /** What to show the rider, e.g. "Horst-link four-bar". */
  label: string;
  /** Set only when the design came verbatim from PRESETS, so the picker can
   *  show what's currently loaded instead of snapping back to a placeholder. */
  presetId?: string;
}

/** A bike photo used purely as a tracing aid — never saved with the design. */
export interface TraceImage {
  src: string;
  imgW: number;
  imgH: number;
  /** mm per image pixel. */
  worldScale: number;
  /** World position of the image's top-left corner. */
  originX: number;
  originY: number;
  opacity: number;
}

const HISTORY_CAP = 50;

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
  /** Zoom multiplier on top of the auto-fit (1 = fit everything in view). */
  zoom: number;
  /** Pan offset in viewBox units, applied after zoom (0,0 = centred fit). */
  pan: XY;

  // --- build mode ---
  mode: Mode;
  tool: Tool;
  /** First pivot picked while drawing a link (the rubber-band anchor). */
  linkAnchor: string | null;
  /** Transient message (e.g. why a delete was refused). */
  notice: string | null;
  past: Design[];
  future: Design[];

  // --- session provenance ---
  /** What's loaded and where it came from (drives the topbar status chip). */
  origin: DesignOrigin;
  /** True once the design differs from the version that was loaded/saved. */
  dirty: boolean;

  // --- photo tracing ---
  trace: TraceImage | null;
  calibrating: boolean;
  calibrationFirst: XY | null;

  // tune-mode design edits
  /**
   * Replace the whole design (New / a preset / a file / a share link).
   *
   * This is *undoable*: the outgoing design is pushed onto the undo stack, so a
   * mis-click on "New" costs one ⌘Z rather than an hour of work. The one
   * exception is `{ persist: false }`, which App uses to restore the previous
   * session on mount — that IS the starting point, so it clears history instead.
   */
  setDesign: (d: Design, opts?: { persist?: boolean; origin?: DesignOrigin }) => void;
  updatePoint: (id: string, x: number, y: number) => void;
  /** Build-mode rear-axle move: x sets the wheelbase (front stays put), y is
   * locked to the rear tyre radius so the rear wheel always touches the ground. */
  dragRearAxle: (x: number) => void;
  setShockStroke: (stroke: number) => void;
  setMetricInputs: (patch: Partial<Design['metrics']>) => void;

  // ui
  selectPoint: (id: string | null) => void;
  setSnap: (on: boolean) => void;
  setGridSize: (mm: number) => void;
  setPlaying: (p: boolean) => void;
  setAnimPos: (t: number) => void;
  setActiveMetric: (m: MetricKey) => void;
  setShowInstantCentre: (s: boolean) => void;
  setDragging: (d: boolean) => void;
  /** Multiply the current zoom (e.g. 1.25 to zoom in, 0.8 to zoom out). */
  zoomBy: (factor: number) => void;
  /** Set zoom and pan together — used by pinch-to-zoom about a focal point. */
  setView: (zoom: number, pan: XY) => void;
  /** Reset to the auto-fit so the whole diagram + photo frame the viewport. */
  fitView: () => void;

  // build mode
  setMode: (m: Mode) => void;
  setTool: (t: Tool) => void;
  setLinkAnchor: (id: string | null) => void;
  setNotice: (n: string | null) => void;
  /** Refine the provenance label after a load (the loader knows what it loaded). */
  noteOrigin: (o: DesignOrigin) => void;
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
  loadTraceImage: (src: string, imgW: number, imgH: number) => void;
  setTraceOpacity: (o: number) => void;
  clearTrace: () => void;
  startCalibration: () => void;
  addCalibrationClick: (world: XY) => void;
  cancelCalibration: () => void;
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

export const useStore = create<AppState>((set, get) => {
  const initialDesign = defaultDesign();

  /** JSON of the design as it was last loaded or saved — the "clean" mark. */
  let baseline = JSON.stringify(initialDesign);
  /** While true, nothing is written to localStorage (see openedFromShareLink). */
  let holdPersist = openedFromShareLink;
  /** The continuous-edit run currently in progress, if any. */
  let runKey: string | null = null;
  let runAt = 0;

  /** Persist only designs that can actually be reloaded (validateDesign-clean). */
  const persist = (d: Design) => {
    if (holdPersist) return; // a share link hasn't earned the rider's session yet
    if (isComplete(d)) saveLast(d);
  };

  /** The rider has touched what's on screen, so it's now theirs to save. */
  const releaseHold = () => { holdPersist = false; };

  /** Set the design and re-derive whether it differs from the clean mark. */
  const applyDesign = (d: Design, extra: Partial<AppState> = {}) =>
    set({ design: d, dirty: JSON.stringify(d) !== baseline, ...extra });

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
    set({ past: [...get().past, get().design].slice(-HISTORY_CAP), future: [] });
  };

  /** End any continuous-edit run, so the next edit starts a fresh undo entry. */
  const endRun = () => { runKey = null; };

  /** Keep the selection across an undo/redo when the pivot still exists —
   *  undo-then-retry is the commonest recovery loop, and re-targeting the pivot
   *  every time makes it worse. */
  const keepSelection = (d: Design, current: string | null) =>
    current && d.points.some((p) => p.id === current) ? current : null;

  /** Apply a design mutation: snapshot for undo, re-derive eyeToEye, persist. */
  const commit = (next: Design) => {
    releaseHold();
    pushHistory();
    const d = recomputeEyeToEye(next);
    applyDesign(d, { notice: null });
    persist(d);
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

    mode: 'tune',
    tool: 'select',
    linkAnchor: null,
    notice: null,
    past: [],
    future: [],

    origin: { kind: 'default', label: initialDesign.name, presetId: 'horst-link' },
    dirty: false,

    trace: null,
    calibrating: false,
    calibrationFirst: null,

    setDesign: (d, opts = { persist: true }) => {
      endRun();
      // `persist: false` is App's mount-time "restore the last session" call.
      // That design IS the starting point, so there is nothing behind it.
      const restoring = opts.persist === false;
      const fromShare = holdPersist && !restoring;
      if (restoring) holdPersist = false;
      baseline = JSON.stringify(d);
      set({
        design: d,
        dirty: false,
        selectedId: null,
        notice: null,
        // Everything else — New, a preset, a file, a share link — REPLACES work
        // in progress, so the outgoing design goes on the undo stack.
        past: restoring ? [] : [...get().past, get().design].slice(-HISTORY_CAP),
        future: [],
        origin: opts.origin ?? {
          kind: restoring ? 'restored' : fromShare ? 'share' : 'file',
          label: d.name,
        },
      });
      if (opts.persist !== false) persist(d);
    },

    updatePoint: (id, x, y) => {
      releaseHold();
      const cur = get().design;
      const d0 = cloneDesign(cur);
      const p = d0.points.find((pt) => pt.id === id);
      if (!p) return;
      p.x = x;
      p.y = y;
      const d = recomputeEyeToEye(d0); // keep the shock's home length consistent
      // One undo entry per drag (captured on grab start); typing coordinates
      // into one field coalesces into one entry per field.
      if (!get().dragging) pushHistory(`point:${id}`);
      applyDesign(d);
      persist(d);
    },

    dragRearAxle: (x) => {
      releaseHold();
      const cur = get().design;
      const axle = cur.points.find((p) => p.id === cur.axleId);
      if (!axle) return;
      const delta = x - axle.x;
      const d = cloneDesign(cur);
      const a = d.points.find((p) => p.id === d.axleId)!;
      a.x = x;
      a.y = d.metrics.rearTyreRadius; // rear wheel sits on the ground
      // Keep the (calibrated) front axle fixed: front x = axle.x − wheelbase, so
      // moving the axle by delta moves the wheelbase by the same delta.
      d.metrics = { ...d.metrics, wheelbase: Math.max(1, d.metrics.wheelbase + delta), touched: true };
      const d2 = recomputeEyeToEye(d);
      if (!get().dragging) pushHistory('axle');
      applyDesign(d2);
      persist(d2);
    },

    setShockStroke: (stroke) => {
      releaseHold();
      // A whole slider drag is one undo entry, not one per pixel.
      if (!get().dragging) pushHistory('shock.stroke');
      const d = cloneDesign(get().design);
      d.shock.stroke = Math.max(5, stroke);
      applyDesign(d);
      persist(d);
    },

    setMetricInputs: (patch) => {
      releaseHold();
      // Coalesce per field, so holding a spinner or typing "1250" is one entry.
      pushHistory(`metrics:${Object.keys(patch).sort().join(',')}`);
      const d = cloneDesign(get().design);
      const m = { ...d.metrics, ...patch, touched: true };
      m.cogHeight = Math.max(1, m.cogHeight);
      m.wheelbase = Math.max(1, m.wheelbase);
      m.chainringTeeth = Math.max(1, m.chainringTeeth);
      m.cogTeeth = Math.max(1, m.cogTeeth);
      m.rearTyreRadius = Math.max(1, m.rearTyreRadius);
      m.frontTyreRadius = Math.max(1, m.frontTyreRadius);
      d.metrics = m;
      // The rear axle sits one tyre-radius above the ground, so a wheel-size
      // change re-grounds it (keeps the rear wheel touching the ground line).
      if (patch.rearTyreRadius !== undefined) {
        const a = d.points.find((p) => p.id === d.axleId);
        if (a) a.y = m.rearTyreRadius;
      }
      const d2 = recomputeEyeToEye(d);
      applyDesign(d2);
      persist(d2);
    },

    selectPoint: (id) => set({ selectedId: id }),
    setSnap: (on) => set({ snap: on }),
    setGridSize: (mm) => set({ gridSize: Math.max(1, mm) }),
    setPlaying: (p) => set({ playing: p }),
    setAnimPos: (t) => set({ animPos: Math.min(1, Math.max(0, t)) }),
    setActiveMetric: (m) => set({ activeMetric: m }),
    setShowInstantCentre: (s) => set({ showInstantCentre: s }),
    zoomBy: (factor) => set((s) => {
      const zoom = Math.min(8, Math.max(0.25, s.zoom * factor));
      const k = zoom / s.zoom; // scale pan too so the view-centre point stays put
      return { zoom, pan: { x: s.pan.x * k, y: s.pan.y * k } };
    }),
    setView: (zoom, pan) => set({ zoom: Math.min(8, Math.max(0.25, zoom)), pan }),
    fitView: () => set({ zoom: 1, pan: { x: 0, y: 0 } }),
    setDragging: (d) => {
      // Snapshot the pre-drag design once, so a whole drag is a single undo.
      if (d && !get().dragging) {
        endRun();
        pushHistory();
      }
      set({ dragging: d });
    },

    // --- build mode ---
    setMode: (m) => set({ mode: m, tool: 'select', linkAnchor: null, notice: null, playing: false }),
    setTool: (t) => set({ tool: t, linkAnchor: null, notice: null, calibrating: false, calibrationFirst: null }),
    setLinkAnchor: (id) => set({ linkAnchor: id }),
    setNotice: (n) => set({ notice: n }),
    noteOrigin: (o) => set({ origin: o }),
    markSaved: () => {
      baseline = JSON.stringify(get().design);
      set({ dirty: false });
    },

    undo: () => {
      endRun();
      const { past, future, design, selectedId } = get();
      if (!past.length) return;
      const prev = past[past.length - 1];
      applyDesign(prev, {
        past: past.slice(0, -1),
        future: [design, ...future],
        selectedId: keepSelection(prev, selectedId),
        notice: null,
      });
      persist(prev);
    },
    redo: () => {
      endRun();
      const { past, future, design, selectedId } = get();
      if (!future.length) return;
      const next = future[0];
      applyDesign(next, {
        future: future.slice(1),
        past: [...past, design],
        selectedId: keepSelection(next, selectedId),
        notice: null,
      });
      persist(next);
    },

    addPivot: (x, y) => {
      const { design, id } = addPoint(get().design, x, y);
      commit(design);
      set({ selectedId: id });
    },
    removePivot: (id) => {
      const r = removePoint(get().design, id);
      if (!r.ok) { set({ notice: r.reason ?? 'Cannot delete that point.' }); return; }
      commit(r.design);
      if (get().selectedId === id) set({ selectedId: null });
    },
    addLinkBetween: (a, b) => {
      const r = addLink(get().design, a, b);
      if (!r.ok) { set({ notice: r.reason ?? 'Cannot link those pivots.', linkAnchor: null }); return; }
      commit(r.design);
      set({ linkAnchor: null });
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
      // Drive-side photos read rear-on-the-left, which is the higher world x, so
      // the photo's left edge (pixel column 0) maps to the HIGHER world x and
      // world x decreases as the pixel column increases. Place it spanning
      // roughly the wheelbase to start, then IMMEDIATELY begin front-wheel
      // calibration — the first step is always positioning the photo.
      const { metrics, axleId, points } = get().design;
      const axle = points.find((p) => p.id === axleId);
      const worldW = metrics.wheelbase || 1240;
      const worldScale = worldW / imgW;
      const worldH = imgH * worldScale;
      const originX = (axle ? axle.x : 0) + worldW * 0.05;
      set({
        trace: { src, imgW, imgH, worldScale, originX, originY: worldH, opacity: 0.55 },
        calibrating: true,
        calibrationFirst: null,
      });
    },
    setTraceOpacity: (o) => {
      const t = get().trace;
      if (t) set({ trace: { ...t, opacity: Math.min(1, Math.max(0, o)) } });
    },
    clearTrace: () => set({ trace: null, calibrating: false, calibrationFirst: null }),

    /** Begin (or restart) front-wheel calibration: click the front axle, then the contact patch. */
    startCalibration: () => set({ calibrating: true, calibrationFirst: null, tool: 'select' }),
    addCalibrationClick: (world) => {
      const { calibrating, calibrationFirst, trace } = get();
      if (!calibrating || !trace) return;
      if (!calibrationFirst) {
        set({ calibrationFirst: world }); // first click = the front axle
        return;
      }
      // Second click = the front tyre's contact patch. It sits directly below
      // the front axle, so only the VERTICAL drop defines the wheel radius (and
      // thus the scale). Lock the patch's x to the axle's first click, so a
      // slightly off-line second click can't skew the radius — and reposition
      // the photo so its front axle lands exactly on the model's front axle.
      const toPx = (w: XY): XY => ({ x: (trace.originX - w.x) / trace.worldScale, y: (trace.originY - w.y) / trace.worldScale });
      const pxAxle = toPx(calibrationFirst);
      const pxPatch = { x: pxAxle.x, y: toPx(world).y };
      const newScale = calibrateScale(pxAxle, pxPatch, get().design.metrics.frontTyreRadius);
      if (newScale <= 0) { set({ calibrating: false, calibrationFirst: null }); return; }
      const { metrics, points, axleId } = get().design;
      const axle = points.find((p) => p.id === axleId);
      const frontAxleX = (axle ? axle.x : 0) - metrics.wheelbase; // model front-axle world x
      set({
        trace: {
          ...trace,
          worldScale: newScale,
          // Place the photo so pxAxle maps to (frontAxleX, frontTyreRadius).
          originX: frontAxleX + pxAxle.x * newScale,
          originY: metrics.frontTyreRadius + pxAxle.y * newScale,
        },
        calibrating: false,
        calibrationFirst: null,
        notice: null,
      });
    },
    cancelCalibration: () => set({ calibrating: false, calibrationFirst: null }),
  };
});
