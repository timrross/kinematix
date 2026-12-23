/**
 * Top-level app: restores a design (the last session, then a share link on top),
 * runs the travel animation, and lays out the drawing beside the readouts.
 * Everything recomputes from the single source of truth, the design.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from './state/store';
import { useDerived, frameIndexFor, sameMechanism } from './state/useDerived';
import { designHealth } from './kinematics/health';
import { designFromHash, loadLast } from './persistence/serialize';
import { loadPhoto } from './persistence/photoStore';
import { STACKED, useMedia } from './ui/useMedia';
import LinkageView from './components/canvas/LinkageView';
import AnimationBar from './components/AnimationBar';
import KeyNumbers from './components/KeyNumbers';
import MetricsPanel from './components/MetricsPanel';
import PivotBar from './components/PivotBar';
import PivotEditor from './components/PivotEditor';
import InputsPanel from './components/InputsPanel';
import StageHint from './components/StageHint';
import TitleStrip from './components/TitleStrip';
import TopBar from './components/TopBar';
import BuildToolbar from './components/BuildToolbar';
import TopologyPanel from './components/TopologyPanel';

const DRAGGED_KEY = 'kinematix.hint.dragged.v1';

/** Strict Mode mounts twice in development; the session must load only once. */
let booted = false;

async function boot() {
  if (booted) return;
  booted = true;
  const hash = location.hash;
  const store = useStore.getState();
  const linked = hash.startsWith('#d=');
  if (linked) history.replaceState(null, '', location.pathname + location.search);

  // The rider's own work goes in first even when a link was opened, so undo
  // brings it straight back.
  const last = loadLast();
  if (last) {
    store.setDesign(last, { origin: { kind: 'restored', label: last.name }, restore: true });
    const photo = await loadPhoto();
    if (photo && !useStore.getState().trace) store.restoreTrace(photo);
  }
  if (!linked) return;
  const shared = designFromHash(hash);
  if (shared) store.setDesign(shared, { origin: { kind: 'share', label: shared.name }, share: true });
  else store.showToast('That share link is damaged or incomplete, so it couldn’t be opened. Ask for it to be sent again.', 'error');
}

export default function App() {
  const design = useStore((s) => s.design);
  const playing = useStore((s) => s.playing);
  const animPos = useStore((s) => s.animPos);
  const mode = useStore((s) => s.mode);
  const compareTo = useStore((s) => s.compareTo);
  const compareOn = useStore((s) => s.compareOn);
  const guide = useStore((s) => s.guide);
  const { undo, redo, setAnimPos, setActiveMetric } = useStore.getState();
  const stacked = useMedia(STACKED);
  const buildMode = mode === 'build';

  const [fresh, setFresh] = useState(() => {
    try { return localStorage.getItem(DRAGGED_KEY) !== '1'; } catch { return false; }
  });
  function onFirstDrag() {
    if (!fresh) return;
    setFresh(false);
    try { localStorage.setItem(DRAGGED_KEY, '1'); } catch { /* private mode is fine */ }
  }

  useEffect(() => { void boot(); }, []);

  // A share link left in the address bar describes the design as it was when
  // shared. After an edit it is stale, and a reload would bring the old one back.
  useEffect(() => useStore.subscribe((s, prev) => {
    if (s.design !== prev.design && location.hash.startsWith('#d=')) {
      history.replaceState(null, '', location.pathname + location.search);
    }
  }), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z') return;
      if (/^(INPUT|TEXTAREA)$/.test((e.target as HTMLElement)?.tagName) && (e.target as HTMLInputElement).type === 'text') return;
      e.preventDefault();
      if (e.shiftKey) redo(); else undo();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo]);

  const { sweep, metrics } = useDerived(design);
  const reference = useDerived(compareTo);
  const changed = useMemo(() => !sameMechanism(design, compareTo), [design, compareTo]);
  // Mid-trace the only thing to compare with is the template it started from.
  const before = changed && compareOn && !guide ? reference.metrics : null;
  const health = useMemo(() => designHealth(design, sweep, metrics), [design, sweep, metrics]);
  const frameIndex = frameIndexFor(sweep, animPos);

  // On a phone the next instruction is at the top of the page.
  const stage = guide?.stage;
  useEffect(() => { if (stage && stacked) window.scrollTo(0, 0); }, [stage, stacked]);

  // Travel animation: ping-pong through the valid travel while playing.
  const dir = useRef(1);
  useEffect(() => {
    if (!playing) return;
    const SECONDS_PER_SWEEP = 2.6;
    let raf = 0;
    let last: number | null = null;
    const tick = (ts: number) => {
      const dt = last === null ? 0 : (ts - last) / 1000;
      last = ts;
      let next = useStore.getState().animPos + (dir.current * dt) / SECONDS_PER_SWEEP;
      if (next >= 1) { next = 1; dir.current = -1; } else if (next <= 0) { next = 0; dir.current = 1; }
      setAnimPos(next);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, setAnimPos]);

  const numbers = <KeyNumbers metrics={metrics} before={before} onPick={buildMode ? undefined : setActiveMetric} />;

  return (
    <div className={`app ${buildMode ? 'build' : ''} ${guide ? `tracing at-${guide.stage}` : ''}`}>
      <TopBar />
      <main className="layout">
        <section className="stage" aria-label="Drawing">
          <BuildToolbar />
          {buildMode && <StageHint health={health} />}
          <div className="canvas-dock">
            <LinkageView sweep={sweep} metrics={metrics} frameIndex={frameIndex} onFirstDrag={onFirstDrag} />
            {!buildMode && <StageHint health={health} />}
            {stacked && !guide && numbers}
          </div>
          <PivotBar fresh={fresh} />
          {!buildMode && (
            <AnimationBar
              travelMm={metrics ? metrics.travel[Math.min(frameIndex, metrics.travel.length - 1)] : null}
              totalTravelMm={metrics?.totalTravel ?? null}
              sagPos={metrics && sweep.validTo > 0 ? metrics.sagIndex / sweep.validTo : null}
            />
          )}
          <TitleStrip health={health} metrics={metrics} />
        </section>

        <aside className="panel" aria-label="Numbers and settings">
          {!stacked && !(guide && guide.stage !== 'check') && numbers}
          {buildMode ? <TopologyPanel health={health} metrics={metrics} /> : (
            <>
              <MetricsPanel metrics={metrics} before={before} health={health} design={design} highlightIndex={frameIndex} changed={changed} />
              <PivotEditor />
            </>
          )}
          {!guide && <InputsPanel />}
          <footer className="foot">
            <span>Free · open source · no account · works offline after the first visit</span>
            <a href="https://github.com/timrross/kinematix" target="_blank" rel="noreferrer">Source</a>
          </footer>
        </aside>
      </main>
    </div>
  );
}
