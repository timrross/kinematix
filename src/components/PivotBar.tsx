/**
 * Exact controls for the selected pivot, right under the drawing. Always the
 * same height, selected or not: if it popped in on selection, the drawing would
 * jump under the pointer at the moment a drag began.
 */

import { useState } from 'react';
import { useStore } from '../state/store';
import NumberField from './NumberField';

const STEPS = [0.1, 1, 5];

export default function PivotBar({ fresh }: { fresh: boolean }) {
  const design = useStore((s) => s.design);
  const selectedId = useStore((s) => s.selectedId);
  const { selectPoint, updatePoint } = useStore.getState();
  const [step, setStep] = useState(1);
  const p = design.points.find((q) => q.id === selectedId) ?? null;
  const isAxle = p?.id === design.axleId;

  // Rearward (+x) is drawn to the left, so "left" adds.
  const nudge = (left: number, up: number) => {
    if (!p) return;
    const r = (v: number) => Math.round(v * 10) / 10;
    updatePoint(p.id, r(p.x + left * step), r(p.y + up * step));
  };

  return (
    <div className="pivot-bar" role="group" aria-label="Selected pivot">
      <select aria-label="Pivot" value={selectedId ?? ''} onChange={(e) => selectPoint(e.target.value || null)}>
        <option value="">Pick a pivot…</option>
        {design.points.map((q) => <option key={q.id} value={q.id}>{q.name}</option>)}
      </select>
      {p ? (
        <>
          <label className="pb-num" title="Millimetres back from the bottom bracket’s starting point">
            <span>x</span>
            <NumberField key={`x${p.id}`} label="x in millimetres, rearward" value={p.x} onCommit={(v) => updatePoint(p.id, v, p.y)} />
          </label>
          <label className="pb-num" title={isAxle ? 'Set by the wheel size' : 'Millimetres up from the ground'}>
            <span>y</span>
            <NumberField key={`y${p.id}`} label="y in millimetres, up from the ground" value={p.y} disabled={isAxle} onCommit={(v) => updatePoint(p.id, p.x, v)} />
          </label>
          <div className="pb-nudge" role="group" aria-label={`Nudge by ${step} mm`}>
            <button onClick={() => nudge(1, 0)} aria-label="Nudge left">←</button>
            <button onClick={() => nudge(-1, 0)} aria-label="Nudge right">→</button>
            <button onClick={() => nudge(0, 1)} disabled={isAxle} aria-label="Nudge up">↑</button>
            <button onClick={() => nudge(0, -1)} disabled={isAxle} aria-label="Nudge down">↓</button>
            <select aria-label="Nudge distance" value={step} onChange={(e) => setStep(parseFloat(e.target.value))}>
              {STEPS.map((s) => <option key={s} value={s}>{s} mm</option>)}
            </select>
          </div>
        </>
      ) : (
        <p className={`pb-hint ${fresh ? 'fresh' : ''}`}>
          {fresh ? <><strong>Drag any dot</strong> to reshape the suspension. The curves follow.</> : 'Drag a dot, or pick one here to type exact numbers.'}
        </p>
      )}
    </div>
  );
}
