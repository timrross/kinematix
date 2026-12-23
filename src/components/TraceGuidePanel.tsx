/**
 * The guided trace, one step at a time: layout, scale, pivots, check. The
 * current instruction is also shown above the drawing (see StageHint), where the
 * rider is actually looking; this panel holds the choices and the numbers.
 */

import { getPoint } from '../kinematics/model';
import { PRESETS } from '../kinematics/presets';
import type { Metrics } from '../kinematics/metrics';
import type { Health } from '../kinematics/health';
import { placementOrder, useStore, type TraceGuide } from '../state/store';
import { InputField, WheelSelect } from './InputsPanel';
import { StrokeField } from './PivotEditor';
import { whereToLook } from './pivotInfo';
import NumberField from './NumberField';
import { flipPhoto } from './usePhotoPicker';

const STAGES: { id: TraceGuide['stage']; label: string }[] = [
  { id: 'layout', label: 'Layout' }, { id: 'scale', label: 'Scale' }, { id: 'place', label: 'Pivots' }, { id: 'check', label: 'Check' },
];

const LAYOUTS: Record<string, string> = {
  'single-pivot': 'One hinge near the cranks. The swingarm is a single solid piece.',
  'horst-link': 'A pivot on the chainstay just ahead of the rear axle, and a rocker up top.',
  'short-link': 'A solid rear triangle held by two short links (VPP, DW-link, Maestro).',
};

export function PhotoSettings() {
  const opacity = useStore((s) => s.trace?.opacity ?? 1);
  const { setTraceOpacity } = useStore.getState();
  return (
    <label className="field">
      <span>Photo strength</span>
      <input type="range" min={0.1} max={1} step={0.05} value={opacity} onChange={(e) => setTraceOpacity(parseFloat(e.target.value))} />
    </label>
  );
}

export default function TraceGuidePanel({ guide, metrics, health }: { guide: TraceGuide; metrics: Metrics | null; health: Health }) {
  const design = useStore((s) => s.design);
  const scaled = useStore((s) => !!s.trace?.axles);
  const first = useStore((s) => s.calibrationFirst);
  const {
    chooseLayout, startCalibration, clearTrace, goToPivot, skipPivot, finishGuide,
  } = useStore.getState();
  const at = STAGES.findIndex((s) => s.id === guide.stage);

  return (
    <section className="guide">
      <ol className="guide-steps">
        {STAGES.map((s, i) => (
          <li key={s.id} className={i === at ? 'now' : i < at ? 'done' : ''} aria-current={i === at ? 'step' : undefined}>{s.label}</li>
        ))}
      </ol>

      {guide.stage === 'layout' && (
        <>
          <h2>What sort of bike is it?</h2>
          <p className="muted-note">This gives you the right set of pivots to place. A square, side-on photo from a few metres back works best.</p>
          <div className="layout-list">
            {PRESETS.filter((p) => LAYOUTS[p.id]).map((p) => (
              <button key={p.id} className="layout-btn" onClick={() => chooseLayout(p.id)}>
                <b>{p.label}</b><span>{LAYOUTS[p.id]}</span>
              </button>
            ))}
            <button className="layout-btn" onClick={() => chooseLayout(null)}>
              <b>Use the pivots I already have</b><span>Keep “{design.name}” and line it up with the photo.</span>
            </button>
          </div>
        </>
      )}

      {guide.stage === 'scale' && (
        <>
          <h2>Set the scale</h2>
          <p className="muted-note">
            Check these two first: every other measurement is scaled from them. Then click the centre of the
            {' '}<b>{first ? 'front' : 'rear'} axle</b> on the photo. Using both axles also straightens a tilted photo.
          </p>
          <InputField name="wheelbase" />
          <WheelSelect />
          <button className="btn" onClick={flipPhoto}>Flip photo (bike faces left)</button>
        </>
      )}

      {guide.stage === 'place' && (
        <>
          <h2>Place the pivots</h2>
          <ul className="place-list">
            {placementOrder(design).map((id) => {
              const p = getPoint(design, id);
              const done = guide.placed.includes(id);
              const now = guide.current === id;
              return (
                <li key={id} className={`${done ? 'done' : ''} ${now ? 'now' : ''}`}>
                  <button onClick={() => goToPivot(id)} aria-current={now ? 'step' : undefined}>
                    <i aria-hidden>{done ? '✓' : ''}</i>
                    <span><b>{p.name}</b>{now && <small>{whereToLook(design, p)}</small>}</span>
                    {done && !now && <em>place again</em>}
                  </button>
                </li>
              );
            })}
          </ul>
          <button className="btn" onClick={skipPivot}>Skip this one for now</button>
          <PhotoSettings />
        </>
      )}

      {guide.stage === 'check' && <Check guide={guide} metrics={metrics} health={health} />}

      <div className="guide-foot">
        {guide.stage === 'check' && <button className="btn btn-primary" onClick={finishGuide}>Finish and tune</button>}
        {(guide.stage === 'place' || guide.stage === 'check') && scaled && (
          <button className="btn" onClick={startCalibration}>Set the scale again</button>
        )}
        <button className="btn btn-quiet" onClick={clearTrace}>Remove photo</button>
      </div>
    </section>
  );
}

function Check({ guide, metrics, health }: { guide: TraceGuide; metrics: Metrics | null; health: Health }) {
  const design = useStore((s) => s.design);
  const { setPublished, goToPivot } = useStore.getState();
  const bb = getPoint(design, design.bbId);
  const axle = getPoint(design, design.axleId);
  const chainstay = Math.hypot(axle.x - bb.x, axle.y - bb.y);
  const left = placementOrder(design).filter((id) => !guide.placed.includes(id));
  const travel = metrics?.totalTravel ?? null;

  return (
    <>
      <h2>Does it match the real bike?</h2>
      {left.length > 0 && (
        <p className="notice">
          Not placed yet: {left.map((id) => getPoint(design, id).name).join(', ')}.{' '}
          <button className="link-btn" onClick={() => goToPivot(left[0])}>Place {left.length === 1 ? 'it' : 'them'}</button>
        </p>
      )}
      {health.kind !== 'ok' && <p className="notice"><b>{health.title}.</b> {health.advice}</p>}
      <p className="muted-note">Type what the maker publishes. The trace never sees these; they only show how close you got.</p>
      <StrokeField />
      <Compare label="Chainstay" published={guide.published.chainstay} traced={chainstay} min={350} max={550}
        onCommit={(v) => setPublished({ chainstay: v })}
        advice="Check the wheelbase figure, then re-place the bottom bracket." />
      <Compare label="Rear travel" published={guide.published.travel} traced={travel} min={50} max={300}
        onCommit={(v) => setPublished({ travel: v })}
        advice="Check the shock stroke first, then re-place the two shock bolts and the rocker pivots: those move travel the most." />
    </>
  );
}

/** How far off is still a good trace? A 2 mm click error moves travel by up to 9%. */
export function verdict(published: number, traced: number): { kind: 'ok' | 'warn' | 'bad'; text: string } {
  const off = traced - published;
  const pct = (off / published) * 100;
  const size = `${off >= 0 ? '+' : '−'}${Math.abs(off).toFixed(0)} mm (${Math.abs(pct).toFixed(1)}%)`;
  if (Math.abs(pct) <= 3) return { kind: 'ok', text: `${size}, a close match` };
  if (Math.abs(pct) <= 9) return { kind: 'warn', text: `${size}, about what a small placing error does` };
  return { kind: 'bad', text: `${size}, too far off` };
}

function Compare({ label, published, traced, min, max, onCommit, advice }: {
  label: string; published?: number; traced: number | null; min: number; max: number; onCommit: (v: number) => void; advice: string;
}) {
  const v = published && traced !== null ? verdict(published, traced) : null;
  return (
    <div className="check-row">
      <label className="field">
        <span>{label}, published (mm)</span>
        <NumberField label={`Published ${label.toLowerCase()} in millimetres`} min={min} max={max} value={published ?? NaN} placeholder="optional" onCommit={onCommit} />
      </label>
      <div className="field"><span>Your trace</span><b className="check-val">{traced === null ? '—' : `${traced.toFixed(0)} mm`}</b></div>
      {v && <p className={`check-verdict ${v.kind}`}>{v.text}.{v.kind !== 'ok' && ` ${advice}`}</p>}
    </div>
  );
}
